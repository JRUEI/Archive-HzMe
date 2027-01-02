#!/usr/bin/env python3
"""用假資料測試更新流程。全部在系統暫存資料夾的副本裡進行，不碰正式網站、紀錄和遠端 GitHub。約 30 秒。"""
import copy, datetime as dt, json, os, re, shutil, subprocess, sys, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
TMP = Path(tempfile.mkdtemp(prefix='hzme-update-test-')).resolve()
REPO, HOME = TMP / 'repo', TMP / 'home'
os.environ['HZME_UPDATE_HOME'] = str(HOME)
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
import update as u  # noqa: E402

done, bad = 0, []


def ok(name, cond, detail=''):
    global done
    done += 1
    print(('通過　' if cond else '失敗　') + name + ('' if cond else f'\n{detail}'))
    if not cond:
        bad.append(name)


def git(*a):
    return subprocess.run(['git', '-C', str(REPO), '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', *a], capture_output=True, text=True, check=True).stdout.strip()


def cli(*a):
    r = subprocess.run([sys.executable, '-B', str(REPO / 'tools/update/update.py'), *a], capture_output=True, text=True, env=ENV)
    return r.returncode, r.stdout + r.stderr


def day(n):
    return (u.today() + dt.timedelta(days=n)).isoformat()


def fake_fetch(tt, status=None, views=None):
    """寫入假的抓取結果，取代 fetch。"""
    run = Path(u.load(HOME / 'current.json')['run'])
    st = {'timetree': {'ok': True}, 'youtube-views': {'ok': True}, 'ticket:eplus.jp': {'ok': False, 'error': 'timeout'}, **(status or {})}
    u.save(run / 'status.json', st)
    u.save(run / 'src-timetree.json', {'months': 5, 'events': tt})
    u.save(run / 'src-youtube-views.json', views or {})
    u.save(run / 'tickets.json', {'eplus.jp/fake': {'url': 'https://eplus.jp/fake', 'error': 'timeout'}})
    u.save(run / 'new-videos.json', [])
    return run


def tt_event(i, title, date, note):
    return {'id': i, 'title': title, 'start': date, 'end': date, 'clock': '', 'place': '測試會場', 'weekly': False, 'note': note, 'updated': ''}


def data():
    return u.parse_data((REPO / 'js/data.js').read_text('utf-8'))


def commit_data(d, msg):
    (REPO / 'js/data.js').write_text(u.dump_data(d), 'utf-8')
    git('commit', '-qam', msg)


# ---- 準備：副本裡放兩場假活動 ----
top = subprocess.run(['git', '-C', str(HERE), 'rev-parse', '--show-toplevel'], capture_output=True, text=True, check=True).stdout.strip()
subprocess.run(['git', 'clone', '-q', '--no-hardlinks', top, str(REPO)], check=True)
git('remote', 'remove', 'origin')
git('checkout', '-qB', 'main')
git('config', 'user.name', 'test')
git('config', 'user.email', 'test@example.invalid')
shutil.copytree(HERE, REPO / 'tools/update', dirs_exist_ok=True, ignore=shutil.ignore_patterns('__pycache__'))
git('add', '-A')
HOME.mkdir()
ENV = {**os.environ, 'HZME_TEST_PORT': os.environ.get('HZME_TEST_PORT', '8171')}
FAKE = {**u.KINDS['taiban'], 'typeBadge': '測試', 'title': '假活動甲', 'shortName': '假活動甲', 'venue': '測試會場', 'openStart': 'OPEN 17:00 / START 18:00', 'liveTime': '19:00–19:25',
        'tokutenTime': '19:40–20:40〈A〉', 'price': '¥1,000', 'salesWindow': '測試', 'url': 'https://t-dv.com/fake-a', 'urlLabel': '測試', 'highlight': '測試', 'ganttTag': '19:00',
        'startAt': f'{day(20)}T17:00:00+09:00', 'endAt': f'{day(20)}T20:40:00+09:00', 'salesStartAt': f'{day(-5)}T21:00:00+09:00', 'salesEndAt': f'{day(19)}T23:59:00+09:00'}
base = data()
for i, extra in (('ev-fake-a', {}), ('ev-fake-b', {'title': '假活動乙', 'shortName': '假活動乙', 'url': 'https://eplus.jp/fake'})):
    e = {'id': i, **FAKE, **extra}
    u.derive(e)
    base['events'].append(e)
commit_data(base, '假活動')
text = u.dump_data(base)

try:
    # ---- 驗證：每種格式錯誤都要被擋下 ----
    ok('原始資料通過驗證', u.validate(text, text) == [], u.validate(text, text))

    def broken(name, want, change):
        d = copy.deepcopy(base)
        change(d)
        er = u.validate(u.dump_data(d), text)
        ok(f'擋下：{name}', any(want in x for x in er), er)
    E = lambda d: next(e for e in d['events'] if e['id'] == 'ev-fake-a')
    broken('不存在的日期', '不是有效時間', lambda d: E(d).update(startAt='2027-02-30T17:00:00+09:00'))
    broken('時間少了時區', '不是有效時間', lambda d: E(d).update(endAt=f'{day(20)}T20:40:00'))
    broken('結束早於開始', '結束早於開始', lambda d: E(d).update(endAt=f'{day(20)}T10:00:00+09:00'))
    broken('星期和日期不符', '照時間欄位應為', lambda d: E(d).update(dateLabel='01.01 (一)'))
    broken('缺必填欄位', '缺少 venue', lambda d: E(d).pop('venue'))
    broken('重複 id', 'id 重複', lambda d: d['events'].append(copy.deepcopy(E(d))))
    broken('連結不是 https', '連結格式錯誤', lambda d: E(d).update(url='javascript:alert(1)'))
    broken('文字夾帶 HTML', '不允許的字元', lambda d: E(d).update(title='<img src=x onerror=1>'))
    broken('活動不見了', '活動意外減少', lambda d: d['events'].remove(E(d)))
    broken('Shorts 不見了', 'Shorts意外減少', lambda d: d['sui']['shorts']['solo'].pop())
    broken('歌詞被改', '不該變動的欄位變了：songs', lambda d: d['songs']['aug32'].update(title='x'))
    broken('觀看次數文字和數字不符', '不符', lambda d: d['sui']['shorts']['solo'][0].update(viewNum=1))
    broken('IG 連結格式錯誤', 'IG 貼文連結格式錯誤', lambda d: d['sui']['instagram'][0].update(url='https://example.com/p/abc/'))
    broken('IG 代碼重複', 'IG 貼文代碼重複', lambda d: d['sui']['instagram'].append(copy.deepcopy(d['sui']['instagram'][0])))
    broken('IG 說明缺少', 'IG 貼文說明缺少', lambda d: d['sui']['instagram'][0].update(desc=''))
    broken('IG 類型無效', 'IG 貼文類型', lambda d: d['sui']['instagram'][0].update(kind='video'))
    ok('IG HTML 分類：GraphSidecar 判為 carousel', u.classify_ig_html('{"__typename":"GraphSidecar"}') == 'carousel')
    ok('IG HTML 分類：GraphImage 判為 single', u.classify_ig_html('{"__typename":"GraphImage"}') == 'single')
    ok('擋下：不是合法的 JSON', u.validate(text.replace('"events": [', '"events": [,', 1), text)[0].startswith('data.js 格式錯誤'))
    ok('擋下：重複的欄位名稱', '重複的欄位' in u.validate(text.replace('"updatedAt"', '"updatedAt": "2026-01-01",\n  "updatedAt"', 1), text)[0])

    # ---- 一個來源讀不到，不影響其他來源 ----
    (TMP / 'f').mkdir()

    def boom():
        raise OSError('連線失敗')
    st = u.fetch_all(TMP / 'f', {'好的': lambda: [1], '壞的': boom})
    ok('來源讀不到時記錄原因，其他照常', st['好的']['ok'] and not st['壞的']['ok'] and '連線失敗' in st['壞的']['error'])
    log = ''.join(f"- {(dt.date(2027, 1, 1) + dt.timedelta(days=i)).isoformat()} 08:00｜沒有變動｜沒有 commit｜讀不到：{b}\n" for i, b in enumerate(['無', 'timetree, base', 'timetree', 'timetree']))
    ok('連續 3 天讀不到算得出來', u.failing(log, dt.date(2027, 1, 4)) == {'timetree': 3})
    ok('中間讀到過就重新計算', u.failing(log.replace('04 08:00', '04 08:00｜x｜x｜讀不到：無\n- 2027-01-04 09:00'), dt.date(2027, 1, 4)) == {})

    # ---- main 有別人的修改 ----
    (REPO / 'index.html').write_text((REPO / 'index.html').read_text('utf-8') + '\n', 'utf-8')
    c, o = cli('start')
    ok('main 有未提交修改時停止，也不動那些修改', c == 1 and '未提交' in o and git('status', '--porcelain') == 'M index.html', o)
    git('checkout', '--', '.')

    # ---- 完整流程：新增活動、改時間、來源讀不到 ----
    before = git('rev-parse', 'main')
    ok('start', cli('start')[0] == 0)
    new = tt_event('901', '假活動丙', day(30), '出演決定\n■ライブ\n12:00-12:25\n🔗 https://t-dv.com/fake-c')
    moved = tt_event('902', '假活動甲', day(20), '■ライブ\n19:30-19:55\n\n■特典会\n20:10-21:10〈B〉\n🔗 https://t-dv.com/fake-a')
    run = fake_fetch([new, moved])
    c, o = cli('compare')
    items = u.load(run / 'items.json')
    report = (run / 'report.md').read_text('utf-8')
    k_new = next((i['key'] for i in items if '假活動丙' in i['title']), '')
    k_time = next((i['key'] for i in items if 'ev-fake-a' in i['title'] and '19:30–19:55' in i['title']), '')
    ok('比對找出新活動', bool(k_new), report)
    ok('比對找出改掉的時間', bool(k_time), report)
    ok('讀不到的來源只列出，不當成取消', 'ticket:eplus.jp：timeout' in report and not any('ev-fake-b' in i['title'] for i in items) and '不代表取消' in report, report)
    others = [i['key'] for i in items if i['key'] not in (k_new, k_time)]
    c_new = {'op': 'event.add', 'kind': 'taiban', 'why': '新活動 假活動丙', 'source': ['https://timetreeapp.com/public_calendars/hzme/events/901'], 'handles': [k_new],
             'event': {**{k: FAKE[k] for k in u.TEXT}, 'title': '假活動丙', 'shortName': '假活動丙', 'url': 'https://t-dv.com/fake-c', 'liveTime': '12:00–12:25', 'tokutenTime': '官方尚未公布特典會時間',
                       'startAt': f'{day(30)}T12:00:00+09:00', 'endAt': f'{day(30)}T12:25:00+09:00'}}
    c_time = {'op': 'event.set', 'id': 'ev-fake-a', 'why': '假活動甲改時間', 'source': ['https://timetreeapp.com/public_calendars/hzme/events/902'], 'handles': [k_time],
              'set': {'liveTime': '19:30–19:55', 'tokutenTime': '20:10–21:10〈B〉', 'endAt': f'{day(20)}T21:10:00+09:00'}}

    def plan(*changes, drop=False):
        u.save(run / 'changes.json', {'summary': '測試更新', 'changes': list(changes), 'skip': [] if drop else [{'key': k, 'reason': '測試'} for k in others]})
        return cli('apply')
    c, o = plan(c_new)
    ok('有項目沒交代就不能套用', c == 1 and k_time in o, o)
    c, o = plan(c_new, {**c_time, 'source': []})
    ok('沒有來源就不能套用', c == 1 and '來源' in o, o)
    c, o = plan(c_new, {**c_time, 'source': ['https://example.com/news']})
    ok('來源不在名單就不能套用', c == 1 and '名單' in o, o)
    c, o = plan(c_new, {**c_time, 'set': {**c_time['set'], 'endAt': f'{day(20)} 21:10'}})
    ok('格式錯誤時驗證擋下', c == 1 and '不是有效時間' in o, o)
    ok('擋下後不能發布，main 沒變', cli('publish')[0] == 1 and git('rev-parse', 'main') == before)
    c, o = plan(c_new, c_time)
    ok('正確的修改可以套用', c == 0, o)
    # 發布前 main 前進了（例如照片牆合併，data.js 多了新欄位）
    d = data()
    d['photoWall'] = [{'id': 'x'}]
    commit_data(d, '別人的更新')
    other = git('rev-parse', 'main')
    c, o = cli('publish')
    d = data()
    ok('main 前進後重新套用、瀏覽器檢查並合併', c == 0 and '已合併進本機 main' in o and '8032' not in o, o)
    ok('新活動和新時間都在，別人的新欄位也在', any(e['title'] == '假活動丙' for e in d['events']) and E(d)['liveTime'] == '19:30–19:55' and d.get('photoWall') == [{'id': 'x'}])
    ok('讀不到來源的活動還在', any(e['id'] == 'ev-fake-b' for e in d['events']))
    ok('歷史只往前加一個 commit', git('rev-parse', 'main~1') == other and '來源：https://timetreeapp.com' in git('log', '-1', '--format=%B'))
    c, o = cli('finish')
    ok('收尾有通知和紀錄', c == 0 and '已更新' in o and '讀不到：ticket:eplus.jp' in (HOME / 'log.md').read_text('utf-8') and not (HOME / 'work').exists(), o)

    # ---- 沒有變動（只有觀看次數不同）----
    head = git('rev-parse', 'main')
    cli('start')
    run = fake_fetch([new, moved], views={i: '999999' for i in u.shorts_index(d)})
    c, o = cli('compare')
    ok('處理過的項目不再重複列出', c == 0 and u.load(run / 'items.json') == [], (run / 'report.md').read_text('utf-8'))
    c, o = cli('finish')
    ok('只有觀看次數變動時不 commit，只記一行', c == 0 and '沒有變動' in o and git('rev-parse', 'main') == head and '沒有 commit' in (HOME / 'log.md').read_text('utf-8').split('\n')[-2], o)

    # ---- 還原 ----
    cli('start')
    run = fake_fetch([new, moved])
    cli('compare')
    u.save(run / 'applied.json', {'changes': 1})
    u.save(run / 'changes.json', {'summary': 'x', 'changes': [{'op': 'event.set', 'id': 'x', 'source': ['x'], 'handles': ['還原的項目']}]})
    u.save(run / 'published.json', {'sha': head, 'summary': 'x'})
    c, o = cli('revert', head)
    ok('還原是新的 commit，不改寫歷史', c == 0 and git('rev-parse', 'main~1') == head and not any(e['title'] == '假活動丙' for e in data()['events']), o)
    c, o = cli('finish')
    ok('還原後的通知寫明已還原，項目下次會再列出', c == 0 and '已還原' in o and '已更新' not in o and '還原的項目' not in u.load(HOME / 'state.json')['skip'], o)

    # ---- finish 自動 push origin main（使用本機臨時 bare repo，絕不碰真實 GitHub）----
    bare = TMP / 'origin.git'
    subprocess.run(['git', 'init', '--bare', '-q', str(bare)], check=True)
    git('remote', 'add', 'origin', str(bare))
    git('push', '-q', '-u', 'origin', 'main')
    bare_rev = lambda: subprocess.run(['git', '-C', str(bare), 'rev-parse', 'refs/heads/main'], capture_output=True, text=True, check=True).stdout.strip()

    # 1) push 成功
    cli('start')
    ev_push_ok = tt_event('903', '假活動丁', day(35), '出演決定\n■ライブ\n14:00-14:25\n🔗 https://t-dv.com/fake-d')
    run = fake_fetch([new, moved, ev_push_ok])
    cli('compare')
    items_p = u.load(run / 'items.json')
    k_ok = next((i['key'] for i in items_p if '假活動丁' in i['title']), '')
    rest_p = [i['key'] for i in items_p if i['key'] != k_ok]
    u.save(run / 'changes.json', {
        'summary': '測試自動 push 成功',
        'changes': [{'op': 'event.add', 'kind': 'taiban', 'why': '新活動 假活動丁',
                     'source': ['https://timetreeapp.com/public_calendars/hzme/events/903'], 'handles': [k_ok],
                     'event': {**{k: FAKE[k] for k in u.TEXT}, 'title': '假活動丁', 'shortName': '假活動丁',
                               'url': 'https://t-dv.com/fake-d', 'liveTime': '14:00–14:25',
                               'tokutenTime': '官方尚未公布特典會時間',
                               'startAt': f'{day(35)}T14:00:00+09:00', 'endAt': f'{day(35)}T14:25:00+09:00'}}],
        'skip': [{'key': k, 'reason': '測試'} for k in rest_p],
    })
    ok('push 成功測試：apply', cli('apply')[0] == 0)
    ok('push 成功測試：publish', cli('publish')[0] == 0)
    local_ok = git('rev-parse', 'main')
    c, o = cli('finish')
    ok('finish 自動 push origin main 成功並更新 bare repo', c == 0 and bare_rev() == local_ok and 'git push origin main' in o and '【需要處理】' not in o and '已 push origin main' in (HOME / 'log.md').read_text('utf-8').splitlines()[-1], o)

    # 2) 遠端已有非衝突新 commit（例如新增 README.md）時，finish 自動同步並成功推送
    remote_work = TMP / 'remote-work'
    subprocess.run(['git', 'clone', '-q', '-b', 'main', str(bare), str(remote_work)], check=True)
    rgit = lambda *a: subprocess.run(['git', '-C', str(remote_work), '-c', 'user.name=remote', '-c', 'user.email=remote@example.invalid', *a], capture_output=True, text=True, check=True).stdout.strip()
    (remote_work / 'README.md').write_text('https://jruei.github.io/Archive-HzMe/\nremote non-conflict update\n', 'utf-8')
    rgit('add', 'README.md')
    rgit('commit', '-qm', 'remote update README')
    rgit('push', '-q', 'origin', 'main')
    remote_nc_sha = bare_rev()

    cli('start')
    ev_sync_ok = tt_event('905', '假活動己', day(37), '出演決定\n■ライブ\n16:00-16:25\n🔗 https://t-dv.com/fake-f')
    run = fake_fetch([new, moved, ev_push_ok, ev_sync_ok])
    cli('compare')
    items_s = u.load(run / 'items.json')
    k_sync = next((i['key'] for i in items_s if '假活動己' in i['title']), '')
    rest_s = [i['key'] for i in items_s if i['key'] != k_sync]
    u.save(run / 'changes.json', {
        'summary': '測試遠端非衝突自動同步推送',
        'changes': [{'op': 'event.add', 'kind': 'taiban', 'why': '新活動 假活動己',
                     'source': ['https://timetreeapp.com/public_calendars/hzme/events/905'], 'handles': [k_sync],
                     'event': {**{k: FAKE[k] for k in u.TEXT}, 'title': '假活動己', 'shortName': '假活動己',
                               'url': 'https://t-dv.com/fake-f', 'liveTime': '16:00–16:25',
                               'tokutenTime': '官方尚未公布特典會時間',
                               'startAt': f'{day(37)}T16:00:00+09:00', 'endAt': f'{day(37)}T16:25:00+09:00'}}],
        'skip': [{'key': k, 'reason': '測試'} for k in rest_s],
    })
    ok('遠端非衝突同步測試：apply', cli('apply')[0] == 0)
    ok('遠端非衝突同步測試：publish', cli('publish')[0] == 0)
    c, o = cli('finish')
    synced_sha = git('rev-parse', 'main')
    ok('遠端已有非衝突新 commit 時 finish 自動同步並成功推送',
       c == 0 and bare_rev() == synced_sha and git('rev-parse', 'main~1') == remote_nc_sha
       and 'remote non-conflict update' in (REPO / 'README.md').read_text('utf-8')
       and any(e['title'] == '假活動己' for e in data()['events'])
       and '已先同步遠端 origin/main 非衝突更動' in o and '【需要處理】' not in o
       and synced_sha[:7] in (HOME / 'log.md').read_text('utf-8').splitlines()[-1]
       and '已 push origin main' in (HOME / 'log.md').read_text('utf-8').splitlines()[-1], o)

    # 3) 遠端有衝突新 commit 時，安全中止 rebase 並輸出【需要處理】（保留本機 main 不回滾）
    rgit('pull', '-q', 'origin', 'main')
    idx_txt = (remote_work / 'index.html').read_text('utf-8')
    (remote_work / 'index.html').write_text(re.sub(r'\?v=[\w.-]+', '?v=remoteconflict99', idx_txt), 'utf-8')
    rgit('add', 'index.html')
    rgit('commit', '-qm', 'remote conflicting index.html version')
    rgit('push', '-q', 'origin', 'main')
    remote_conflict_sha = bare_rev()

    cli('start')
    ev_conflict = tt_event('906', '假活動庚', day(38), '出演決定\n■ライブ\n17:00-17:25\n🔗 https://t-dv.com/fake-g')
    run = fake_fetch([new, moved, ev_push_ok, ev_sync_ok, ev_conflict])
    cli('compare')
    items_c = u.load(run / 'items.json')
    k_conf = next((i['key'] for i in items_c if '假活動庚' in i['title']), '')
    rest_c = [i['key'] for i in items_c if i['key'] != k_conf]
    u.save(run / 'changes.json', {
        'summary': '測試遠端衝突安全中止 rebase',
        'changes': [{'op': 'event.add', 'kind': 'taiban', 'why': '新活動 假活動庚',
                     'source': ['https://timetreeapp.com/public_calendars/hzme/events/906'], 'handles': [k_conf],
                     'event': {**{k: FAKE[k] for k in u.TEXT}, 'title': '假活動庚', 'shortName': '假活動庚',
                               'url': 'https://t-dv.com/fake-g', 'liveTime': '17:00–17:25',
                               'tokutenTime': '官方尚未公布特典會時間',
                               'startAt': f'{day(38)}T17:00:00+09:00', 'endAt': f'{day(38)}T17:25:00+09:00'}}],
        'skip': [{'key': k, 'reason': '測試'} for k in rest_c],
    })
    ok('遠端衝突測試：apply', cli('apply')[0] == 0)
    ok('遠端衝突測試：publish', cli('publish')[0] == 0)
    local_conflict_sha = git('rev-parse', 'main')
    c, o = cli('finish')
    ok('遠端有衝突時安全中止 rebase、保留本機 main 並輸出【需要處理】',
       c == 0 and git('rev-parse', 'main') == local_conflict_sha and bare_rev() == remote_conflict_sha
       and git('status', '--porcelain') == ''
       and not (REPO / '.git/rebase-merge').exists() and not (REPO / '.git/rebase-apply').exists()
       and any(e['title'] == '假活動庚' for e in data()['events'])
       and '【需要處理】' in o and 'rebase 衝突' in o and 'git rebase --abort' in o and '未回滾' in o
       and 'push 失敗' in (HOME / 'log.md').read_text('utf-8').splitlines()[-1]
       and not (HOME / 'current.json').exists() and not (HOME / 'work').exists(), o)

    # 重設遠端回對齊本機 main，再測 remote hook 拒絕 push
    git('push', '-q', '--force', 'origin', 'main')

    # 4) push 失敗：不回滾本機 main，通知標示【需要處理】並清理工作副本
    hook = bare / 'hooks' / 'pre-receive'
    hook.write_text('#!/bin/sh\necho "remote rejected for test" >&2\nexit 1\n', 'utf-8')
    hook.chmod(0o755)
    bare_before = bare_rev()
    cli('start')
    ev_push_fail = tt_event('904', '假活動戊', day(36), '出演決定\n■ライブ\n15:00-15:25\n🔗 https://t-dv.com/fake-e')
    run = fake_fetch([new, moved, ev_push_ok, ev_sync_ok, ev_conflict, ev_push_fail])
    cli('compare')
    items_f = u.load(run / 'items.json')
    k_fail = next((i['key'] for i in items_f if '假活動戊' in i['title']), '')
    rest_f = [i['key'] for i in items_f if i['key'] != k_fail]
    u.save(run / 'changes.json', {
        'summary': '測試自動 push 失敗處理',
        'changes': [{'op': 'event.add', 'kind': 'taiban', 'why': '新活動 假活動戊',
                     'source': ['https://timetreeapp.com/public_calendars/hzme/events/904'], 'handles': [k_fail],
                     'event': {**{k: FAKE[k] for k in u.TEXT}, 'title': '假活動戊', 'shortName': '假活動戊',
                               'url': 'https://t-dv.com/fake-e', 'liveTime': '15:00–15:25',
                               'tokutenTime': '官方尚未公布特典會時間',
                               'startAt': f'{day(36)}T15:00:00+09:00', 'endAt': f'{day(36)}T15:25:00+09:00'}}],
        'skip': [{'key': k, 'reason': '測試'} for k in rest_f],
    })
    ok('push 失敗測試：apply', cli('apply')[0] == 0)
    ok('push 失敗測試：publish', cli('publish')[0] == 0)
    local_fail = git('rev-parse', 'main')
    c, o = cli('finish')
    ok('push 失敗不回滾本機 main，輸出【需要處理】與錯誤訊息並正常收尾',
       c == 0 and git('rev-parse', 'main') == local_fail and bare_rev() == bare_before
       and any(e['title'] == '假活動戊' for e in data()['events'])
       and '【需要處理】' in o and 'git push origin main 失敗' in o and '未回滾' in o and 'remote rejected for test' in o
       and 'push 失敗' in (HOME / 'log.md').read_text('utf-8').splitlines()[-1]
       and not (HOME / 'current.json').exists() and not (HOME / 'work').exists(), o)

    # 5) 沒有變動時不觸發 push（即使 remote hook 會擋）
    cli('start')
    run = fake_fetch([new, moved, ev_push_ok, ev_sync_ok, ev_conflict, ev_push_fail])
    cli('compare')
    c, o = cli('finish')
    ok('沒有變動時不執行 push，不誤報 push 失敗', c == 0 and '沒有變動' in o and '【需要處理】' not in o, o)

    ok('main 是乾淨的，沒有留下暫存工作副本', git('status', '--porcelain') == '' and len(git('worktree', 'list').split('\n')) == 1)
finally:
    shutil.rmtree(TMP, ignore_errors=True)

print(f'\n{done - len(bad)}/{done} 通過' + ('；失敗：' + '、'.join(bad) if bad else ''))
sys.exit(1 if bad else 0)
