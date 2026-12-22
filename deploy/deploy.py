"""Deploy Nila Physiotherapy (T_NilaPhysiotherapy) to the Contabo server with paramiko.

Touches only this app's own pieces on the server:
  /opt/projects/nilaphysiotherapy            (project folder)
  nilaphysiotherapy-frontend / -backend      (containers, compose project "nilaphysiotherapy")
  /etc/nginx/sites-available/nilaphysiotherapy.conf (+ its sites-enabled symlink)
Other apps, sites and databases are left alone.

Usage (from the project root):
  python deploy/deploy.py            # full deploy
  python deploy/deploy.py --init-db  # also run the (re-runnable) schema script
DEPLOY_HOST / DEPLOY_USER may be set to override the defaults below. The server password is asked
for on every run (typed, never shown or stored), so each deployment is confirmed by hand.
"""
import getpass
import io
import subprocess
import os
import sys
import tarfile
import time

import paramiko

# The server's build output contains characters such as a check mark. A Windows
# console uses cp1252 by default and would crash printing them, so print UTF-8
# and swap anything the console still can't show for a placeholder.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding='utf-8', errors='replace')
    except (AttributeError, ValueError):
        pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = 'nilaphysiotherapy'
REMOTE_DIR = f'/opt/projects/{APP}'
SUBDOMAIN = 'nilaphysiotherapy.thangaminfotech.com'
# .wwebjs_auth / .wwebjs_cache hold a local WhatsApp login session: never upload them.
SKIP = {'node_modules', 'dist', '.git', '.claude', '__pycache__', '.wwebjs_auth', '.wwebjs_cache'}


def build_archive():
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz') as tar:
        for name in ['backend', 'frontend', 'deploy', 'docker-compose.yml']:
            tar.add(os.path.join(ROOT, name), arcname=name,
                    filter=lambda ti: None if set(ti.name.split('/')) & SKIP else ti)
    buf.seek(0)
    return buf


def run(ssh, cmd, check=True):
    print(f'$ {cmd}')
    _, out, err = ssh.exec_command(cmd, get_pty=True)
    for line in iter(out.readline, ''):
        print('  ' + line.rstrip())
    code = out.channel.recv_exit_status()
    e = err.read().decode().strip()
    if e:
        print('  ' + e)
    if check and code != 0:
        sys.exit(f'Command failed ({code}): {cmd}')
    return code


def git(*args):
    try:
        return subprocess.run(['git', *args], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return ''


def main():
    host = os.environ.get('DEPLOY_HOST', '156.67.104.242')
    user = os.environ.get('DEPLOY_USER', 'root')
    if not os.path.exists(os.path.join(ROOT, 'backend', '.env')):
        sys.exit('backend/.env is missing (copy backend/.env.example and fill it in).')

    # Say what is about to go out, then ask for the password: typing it confirms this deployment.
    branch = git('branch', '--show-current') or '?'
    commit = git('log', '-1', '--format=%h %s') or '?'
    dirty = git('status', '--porcelain')
    print(f'Deploying {APP} to {user}@{host}  ->  https://{SUBDOMAIN}')
    print(f'  branch: {branch}   commit: {commit}')
    if dirty:
        print('  note: this folder has uncommitted changes; they are deployed too:')
        for line in dirty.splitlines()[:10]:
            print('    ' + line)
    try:
        password = getpass.getpass(f'Password for {user}@{host} (Enter on empty cancels): ')
    except (KeyboardInterrupt, EOFError):
        sys.exit('\nCancelled: nothing was deployed.')
    if not password:
        sys.exit('Cancelled: nothing was deployed.')

    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    ssh.connect(host, username=user, password=password, timeout=30)

    # Ports must be free unless they're already ours (a redeploy).
    run(ssh, "if ss -ltnp | grep -E ':(3230|5230)\\b' | grep -vq docker-proxy; then "
             "echo 'port 3230/5230 is used by something else'; exit 1; fi")
    # Docker port mappings don't always show in ss (no userland proxy), so ask Docker too.
    run(ssh, "if docker ps --format '{{.Names}} {{.Ports}}' | grep -E ':(3230|5230)->' | grep -v '^nilaphysiotherapy-'; then "
             "echo 'port 3230/5230 is mapped by another container'; exit 1; fi")

    stamp = time.strftime('%Y%m%d-%H%M%S')
    run(ssh, f'if [ -d {REMOTE_DIR} ]; then tar -czf /opt/projects/{APP}-backup-{stamp}.tgz '
             f'-C /opt/projects {APP}; fi')
    run(ssh, f'mkdir -p {REMOTE_DIR}')

    print('Uploading project...')
    sftp = ssh.open_sftp()
    sftp.putfo(build_archive(), f'/tmp/{APP}.tgz')
    sftp.close()
    run(ssh, f'tar -xzf /tmp/{APP}.tgz -C {REMOTE_DIR} && rm -f /tmp/{APP}.tgz')

    run(ssh, f'cd {REMOTE_DIR} && docker compose -p {APP} up -d --build')
    if '--init-db' in sys.argv:
        run(ssh, f'docker exec {APP}-backend node src/db/initDb.js')

    # nginx: add our own site file only, test, and back it out if the test fails.
    conf = f'/etc/nginx/sites-available/{APP}.conf'
    run(ssh, f'cp {REMOTE_DIR}/deploy/nginx-site.conf {conf} && '
             f'ln -sfn {conf} /etc/nginx/sites-enabled/{APP}.conf')
    if run(ssh, 'nginx -t', check=False) != 0:
        run(ssh, f'rm -f /etc/nginx/sites-enabled/{APP}.conf', check=False)
        sys.exit('nginx -t failed; the new site was removed again, nginx not reloaded.')
    run(ssh, 'systemctl reload nginx')

    time.sleep(5)
    run(ssh, f'docker ps --filter name={APP} --format "{{{{.Names}}}} {{{{.Status}}}}"')
    run(ssh, f'curl -sS --resolve {SUBDOMAIN}:443:127.0.0.1 https://{SUBDOMAIN}/api/health', check=False)
    run(ssh, f'curl -sS -o /dev/null -w "frontend %{{http_code}}\\n" --resolve {SUBDOMAIN}:443:127.0.0.1 https://{SUBDOMAIN}/', check=False)
    ssh.close()
    print(f'Done: https://{SUBDOMAIN}')


if __name__ == '__main__':
    main()
