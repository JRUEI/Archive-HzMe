#!/usr/bin/env python3
"""HzMe 本機與 Tailscale 專用靜態網站伺服器（僅用 Python 標準庫）。

安全限制：
- 只允許綁定本機迴路（127.0.0.1 / ::1）與 Tailscale 內網位址（100.64.0.0/10、fd7a:115c:a1e0::/48）。
- 絕不綁定 0.0.0.0、:: 或區網介面（en0/en1）。
- 拒絕存取 .git 與所有點開頭的隱藏檔／資料夾（回 404），並停用目錄清單（回 403）。
"""
import argparse
import datetime as dt
import ipaddress
import posixpath
import re
import signal
import socket
import subprocess
import sys
import threading
import urllib.parse
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

TAILSCALE_BIN = Path('/Applications/Tailscale.app/Contents/MacOS/Tailscale')
TAILSCALE_V4_NET = ipaddress.IPv4Network('100.64.0.0/10')
TAILSCALE_V6_NET = ipaddress.IPv6Network('fd7a:115c:a1e0::/48')


def log(msg):
    ts = dt.datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    print(f'[{ts}] {msg}', flush=True)


def is_tailscale_ip(ip_obj):
    if isinstance(ip_obj, ipaddress.IPv4Address):
        return ip_obj in TAILSCALE_V4_NET
    if isinstance(ip_obj, ipaddress.IPv6Address):
        return ip_obj in TAILSCALE_V6_NET
    return False


def validate_bind_ip(addr):
    try:
        ip_obj = ipaddress.ip_address(addr)
    except ValueError as exc:
        raise ValueError(f'無效的綁定位址：{addr}') from exc
    if ip_obj.is_unspecified or not (ip_obj.is_loopback or is_tailscale_ip(ip_obj)):
        raise ValueError(f'拒絕綁定非本機／非 Tailscale 位址：{addr}')
    return ip_obj


def utun_tailscale_ips():
    """從本機 UP 的 utun* 介面找出 Tailscale 網段 IP。"""
    try:
        out = subprocess.run(['/sbin/ifconfig'], capture_output=True, text=True, timeout=5, check=True).stdout
    except (OSError, subprocess.SubprocessError):
        return set()
    ips = set()
    active_utun = False
    for line in out.splitlines():
        if line and not line[0].isspace():
            head = line.split(':', 1)
            name = head[0]
            flags = head[1] if len(head) > 1 else ''
            active_utun = name.startswith('utun') and '<' in flags and 'UP' in flags.split('<', 1)[1].split('>', 1)[0].split(',')
            continue
        if not active_utun:
            continue
        m = re.match(r'^\s+inet6?\s+([^\s%]+)', line)
        if not m:
            continue
        try:
            ip_obj = ipaddress.ip_address(m.group(1))
        except ValueError:
            continue
        if is_tailscale_ip(ip_obj):
            ips.add(str(ip_obj))
    return ips


def cli_tailscale_ips():
    """向 Tailscale CLI 查詢本機目前的 Tailscale IP；失敗時回傳 None。"""
    if not TAILSCALE_BIN.exists():
        return None
    try:
        r = subprocess.run([str(TAILSCALE_BIN), 'ip'], capture_output=True, text=True, timeout=3)
    except (OSError, subprocess.SubprocessError):
        return None
    if r.returncode != 0:
        return None
    ips = set()
    for line in r.stdout.splitlines():
        raw = line.strip()
        if not raw:
            continue
        try:
            ip_obj = ipaddress.ip_address(raw)
        except ValueError:
            continue
        if is_tailscale_ip(ip_obj):
            ips.add(str(ip_obj))
    return ips


def discover_tailscale_ips():
    """回傳目前本機可用於綁定的 Tailscale IP 集合。"""
    iface_ips = utun_tailscale_ips()
    if not iface_ips:
        return set()
    cli_ips = cli_tailscale_ips()
    if cli_ips:
        matched = iface_ips & cli_ips
        if matched:
            return matched
    return iface_ips


class IPv4HTTPServer(ThreadingHTTPServer):
    address_family = socket.AF_INET
    allow_reuse_address = True
    daemon_threads = True


class IPv6HTTPServer(ThreadingHTTPServer):
    address_family = socket.AF_INET6
    allow_reuse_address = True
    daemon_threads = True

    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
        super().server_bind()


class HardenedStaticHandler(SimpleHTTPRequestHandler):
    server_version = 'HzMeStatic'
    sys_version = ''

    def _has_forbidden_segment(self, raw_path):
        if '\x00' in raw_path or '\\' in raw_path:
            return True
        decoded = urllib.parse.unquote(raw_path)
        if '\x00' in decoded or '\\' in decoded:
            return True
        for candidate in (raw_path, decoded, posixpath.normpath(decoded)):
            for seg in candidate.split('/'):
                if seg.startswith('.'):
                    return True
        return False

    def send_head(self):
        raw_path = urllib.parse.urlsplit(self.path).path
        if self._has_forbidden_segment(raw_path):
            self.send_error(HTTPStatus.NOT_FOUND, 'Not Found')
            return None

        root = Path(self.directory).resolve()
        fs_path = Path(self.translate_path(self.path))
        try:
            resolved = fs_path.resolve()
            rel = resolved.relative_to(root)
        except (OSError, ValueError):
            self.send_error(HTTPStatus.NOT_FOUND, 'Not Found')
            return None

        if any(part.startswith('.') for part in rel.parts):
            self.send_error(HTTPStatus.NOT_FOUND, 'Not Found')
            return None

        if resolved.is_dir():
            if not ((resolved / 'index.html').is_file() or (resolved / 'index.htm').is_file()):
                self.send_error(HTTPStatus.FORBIDDEN, 'Directory listing is disabled')
                return None

        return super().send_head()

    def list_directory(self, path):
        self.send_error(HTTPStatus.FORBIDDEN, 'Directory listing is disabled')
        return None

    def log_message(self, fmt, *args):
        log(f'{self.address_string()} - {fmt % args}')


def format_url(addr, port):
    ip_obj = ipaddress.ip_address(addr)
    host = f'[{ip_obj}]' if isinstance(ip_obj, ipaddress.IPv6Address) else str(ip_obj)
    return f'http://{host}:{port}/'


def start_listener(addr, port, directory):
    ip_obj = validate_bind_ip(addr)
    cls = IPv6HTTPServer if isinstance(ip_obj, ipaddress.IPv6Address) else IPv4HTTPServer
    handler = partial(HardenedStaticHandler, directory=str(directory))
    srv = cls((str(ip_obj), port), handler)
    th = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': 0.5}, daemon=True)
    th.start()
    log(f'開始監聽 {format_url(str(ip_obj), port)}（目錄：{directory}）')
    return srv, th


def stop_listener(addr, port, pair):
    srv, th = pair
    try:
        srv.shutdown()
        srv.server_close()
        th.join(timeout=3)
    finally:
        log(f'已停止監聽 {format_url(addr, port)}')


def main():
    default_dir = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description='HzMe 本機與 Tailscale 專用靜態網站伺服器')
    parser.add_argument('--dir', default=str(default_dir), help='網站根目錄（預設為專案根目錄）')
    parser.add_argument('--bind', default='127.0.0.1', help='本機綁定位址（預設 127.0.0.1，僅允許迴路或 Tailscale 位址）')
    parser.add_argument('--port', type=int, default=8032, help='監聽埠號（預設 8032）')
    parser.add_argument('--tailscale', action='store_true', help='同時監聽本機 Tailscale 介面位址，並自動追蹤介面就緒與位址變更')
    parser.add_argument('--poll', type=float, default=5.0, help='Tailscale 介面檢查間隔秒數（預設 5）')
    args = parser.parse_args()

    root = Path(args.dir).resolve()
    if not root.is_dir():
        print(f'錯誤：找不到網站目錄 {root}', file=sys.stderr)
        return 1

    validate_bind_ip(args.bind)

    stop_event = threading.Event()

    def handle_signal(signum, _frame):
        log(f'收到訊號 {signum}，準備關閉伺服器')
        stop_event.set()

    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)

    listeners = {}
    try:
        listeners[args.bind] = start_listener(args.bind, args.port, root)
    except OSError as exc:
        log(f'無法監聽 {format_url(args.bind, args.port)}：{exc}')
        return 1

    ts_waiting_logged = False
    ts_failed = {}
    try:
        while not stop_event.is_set():
            if args.tailscale:
                desired = discover_tailscale_ips() - {args.bind}
                if not desired and not ts_waiting_logged:
                    log('尚未偵測到 Tailscale 介面，等待就緒中（本機 127.0.0.1 已可存取）')
                    ts_waiting_logged = True
                elif desired:
                    ts_waiting_logged = False

                current_ts = set(listeners.keys()) - {args.bind}
                for gone in sorted(current_ts - desired):
                    stop_listener(gone, args.port, listeners.pop(gone))
                    ts_failed.pop(gone, None)

                for added in sorted(desired - current_ts):
                    try:
                        listeners[added] = start_listener(added, args.port, root)
                        ts_failed.pop(added, None)
                    except OSError as exc:
                        msg = str(exc)
                        if ts_failed.get(added) != msg:
                            log(f'暫時無法綁定 Tailscale 位址 {format_url(added, args.port)}：{msg}，稍後重試')
                            ts_failed[added] = msg

                wait_sec = 2.0 if not desired or ts_failed else max(1.0, args.poll)
            else:
                wait_sec = 30.0
            stop_event.wait(wait_sec)
    finally:
        for addr in list(listeners.keys()):
            stop_listener(addr, args.port, listeners.pop(addr))
    return 0


if __name__ == '__main__':
    sys.exit(main())
