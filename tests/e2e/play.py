"""複数のスマホ（ブラウザ）で実際の画面を操作して、最初から最後まで遊ぶ試験。
使い方: python3 tests/e2e/play.py 4   （人数。省略時は4）"""
import re, subprocess, sys, time, os, signal
from playwright.sync_api import sync_playwright
N = int(sys.argv[1]) if len(sys.argv) > 1 else 4
OUT = os.environ.get('SHOTS', '/tmp/shots'); os.makedirs(OUT, exist_ok=True)
open('/tmp/engi-server-entry.mjs', 'w').write(f"import {{serve}} from '{os.getcwd()}/tests/sim/server.ts'; serve()")
subprocess.run(['npx', 'rolldown', '/tmp/engi-server-entry.mjs', '-p', 'node', '-o', '/tmp/engi-server.mjs'], check=True, stdout=subprocess.DEVNULL)
subprocess.run(['npx', 'vite', 'build', '--mode', 'e2e', '--outDir', '/tmp/engi-e2e', '--emptyOutDir'], check=True, stdout=subprocess.DEVNULL,
               env={**os.environ, 'VITE_FIREBASE_CONFIG': 'apiKey:"x",projectId:"x"'})
procs = [subprocess.Popen(['node', '/tmp/engi-server.mjs']), subprocess.Popen([sys.executable, '-m', 'http.server', '5199', '-d', '/tmp/engi-e2e'], stderr=subprocess.DEVNULL)]
URL = 'http://localhost:5199/'
errors = []
def ok(c, m):
    print('OK ' if c else 'NG ', m)
    if not c: errors.append(m)
try:
    time.sleep(1.5)
    with sync_playwright() as p:
        b = p.chromium.launch()
        def phone(url=URL):
            c = b.new_context(viewport={'width': 360, 'height': 740}, device_scale_factor=2, has_touch=True, is_mobile=True, locale='ja-JP')
            g = c.new_page(); g.set_default_timeout(15000)
            g.on('pageerror', lambda e: errors.append('画面エラー: ' + str(e)))
            g.goto(url); return g
        def shot(g, n):
            w = g.evaluate('document.documentElement.scrollWidth')
            if w > 360: ok(False, f'{n}: 横にはみ出し {w}')
            g.screenshot(path=f'{OUT}/{n}.png', full_page=True)
        def tap(g, name, exact=True): g.get_by_role('button', name=name, exact=exact).click()
        h1 = lambda g: g.locator('h1').inner_text()
        host = phone(); shot(host, '1-top')
        tap(host, '遊び方'); shot(host, '1-howto'); tap(host, 'トップに戻る')
        tap(host, 'ルームを作る'); host.fill('#name', 'とみー'); tap(host, 'ルームを作る')
        code = re.sub(r'\D', '', host.locator('.invite strong').inner_text())
        names = ['はなこ', 'けんじろうさんです一', 'さくら', 'ゆうた', 'まさえ', 'こうじ', 'みどり', 'てつや', 'よしこ'][:N - 1]
        ps = [host]
        for i, n in enumerate(names):
            g = phone(URL + f'?room={code}&openExternalBrowser=1')
            if i == 0: g.wait_for_selector('#code'); shot(g, '2-join')
            g.fill('#name', n); tap(g, '参加する'); ps.append(g)
        host.get_by_text(f'参加者 {N}名').wait_for(); shot(host, '2-lobby')
        tap(host, 'ゲーム設定'); shot(host, '3-settings')
        tap(host, 'お題の数を減らす'); [tap(host, '演技時間を減らす') for _ in range(4)]
        tap(host, '保存して待機画面へ')
        ps[1].get_by_text('お題1問・演技10秒').wait_for()
        tap(host, 'ゲーム開始'); shot(host, '3-confirm'); tap(host, f'{N}名で始める')
        acted = set()
        for t in range(N):
            for g in ps: g.get_by_text(f'{t+1}人目').wait_for()
            actor = next(g for g in ps if 'あなたの番です' in h1(g)); rest = [g for g in ps if g is not actor]
            acted.add(ps.index(actor))
            if t == 0: shot(rest[0], '4-odai'); shot(actor, '5-actor'); ok(actor.get_by_role('button', name='演技開始').is_disabled(), 'カード確認前は演技開始を押せない')
            tap(actor, 'カードを確認'); actor.locator('.card strong').wait_for()
            secret = actor.locator('.card strong').inner_text()
            if t == 0:
                shot(actor, '5-card'); ok(all(g.locator('.card').count() == 0 for g in rest), '本人以外の画面にカードが出ていない')
                actor.reload(); actor.get_by_role('button', name='カードを確認').click()
                ok(actor.locator('.card strong').inner_text() == secret, '画面を更新しても同じカード')
            tap(actor, '演技開始'); rest[0].get_by_text('を見て！').wait_for()
            if t == 0: shot(actor, '5-acting'); shot(rest[0], '4-watch')
            if t != 1: tap(actor, '演技おわり')   # 2人目は時間切れにまかせる
            for i, g in enumerate(rest):
                g.get_by_text('の気持ちは？').wait_for()
                opts = g.locator('.choose button')
                k = next(j for j in range(opts.count()) if opts.nth(j).locator('span').inner_text() == secret)
                if t == 2 and i == 0: continue   # 3人目のとき、1人は未回答
                opts.nth(k if i % 2 == 0 else (k + 1) % opts.count()).click()
                if t == 0 and i == 0: shot(g, '6-vote')
                g.get_by_role('button', name=re.compile('で回答する')).click()
                if t == 0 and i == 0:
                    g.get_by_text('回答しました').wait_for(); shot(g, '6-voted'); shot(actor, '6-actor')
                    ok(secret not in rest[1].locator('main').inner_text().replace(''.join(rest[1].locator('.choose').all_inner_texts()), ''), 'ほかの人の回答が見えていない')
                    g.reload(); g.get_by_text('回答しました').wait_for(); ok(True, '回答後に画面を更新しても復帰する')
            for g in ps: g.get_by_text('現在の順位').wait_for(timeout=30000)
            tables = {re.sub(r'あなた|\s', '', g.locator('.ranks').inner_text()) for g in ps}
            ok(len(tables) == 1, f'{t+1}人目: 全員の順位表が同じ')
            if t == 0: shot(host, '7-result'); shot(rest[1], '7-result-guest')
            if t == 2: ok('回答なし' in host.locator('.answers').inner_text(), '未回答は「回答なし」')
            tap(host, '最終結果を見る' if t == N - 1 else '次の演技へ')
        ok(len(acted) == N, '全員が1回ずつ演技した')
        for g in ps: g.get_by_text('全員の順位').wait_for()
        shot(ps[1], '8-final-guest'); shot(host, '8-final')
        tap(host, 'もう一度遊ぶ'); ps[1].get_by_text('参加者を待っています').wait_for(); ok(True, 'もう一度遊ぶで待機画面へ')
        if N == 4:
            tap(host, 'ゲーム開始'); tap(host, '4名で始める'); ps[1].get_by_text('1人目').wait_for()
            ps[2].locator('.menu summary').click(); tap(ps[2], 'ルームから退室する'); tap(ps[2], '退室する')
            ps[2].get_by_role('button', name='ルームに参加').wait_for(); ok(True, '途中退室してトップに戻る')
            host.context.close()
            g = ps[1]; g.get_by_text('代わりにホストになる').wait_for(timeout=100000); shot(g, '9-takeover')
            tap(g, '代わりにホストになる'); g.locator('.menu summary').click(); tap(g, 'ここでゲームを終える'); tap(g, '終えて結果を見る')
            ps[3].get_by_text('全員の順位').wait_for(); ok(True, 'ホストが消えても引き継いで終えられる')
        b.close()
finally:
    for q in procs: q.send_signal(signal.SIGTERM)
print('失敗:', errors) if errors else print('すべて合格')
sys.exit(bool(errors))
