// ライフクエスト ローダー(Scriptable 用)
// これを1回だけ貼っておけば、本体のスクリプトは GitHub から自動で最新版になります。
// ・ウィジェットからタップして開いたとき … 毎回、最新版を確認
// ・ホーム画面のウィジェット表示 … 6時間に1回だけ確認(表示を速くするため)
// 電波がないときは、前に取ってきた版で動きます。
// しくみ:
// ・GitHub に「いちばん新しい更新の番号」を聞き、手元と同じなら取り直さない
// ・新しいときは、その番号つきの URL から本体を取る(中身が固定なので、古いキャッシュをつかまない)
// ・取った本体は「目印+構文チェック」を通ったときだけ入れ替え、ひとつ前の版はバックアップに残す
// ・ウィジェットの表示でエラーが出たときだけ、バックアップの版で作り直す
//   (ゲームを開いているときは、二重に動かないように、エラーを出して止める)
// ・PINNED_COMMIT に更新の番号を入れると、その版に固定できる(自動更新は止まる)
// icon-color: deep-blue; icon-glyph: magic;

const REPO = "23rd207/lifequest";
const FILE = "lifequest-widget.js";
const PINNED_COMMIT = ""; // 例: "a1b2c3d…" を入れると固定。空なら自動更新

const rawUrl = ref => "https://raw.githubusercontent.com/" + REPO + "/" + ref + "/" + FILE;
const API_URL = "https://api.github.com/repos/" + REPO + "/commits/main";

const fm = FileManager.local();
const dir = fm.documentsDirectory();
const CORE = fm.joinPath(dir, "lifequest-core.js");
const BAK = fm.joinPath(dir, "lifequest-core.bak.js");
const STAMP = fm.joinPath(dir, "lifequest-core.time");
const SHAF = fm.joinPath(dir, "lifequest-core.sha");

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const inWidget = config.runsInWidget;

function readSafe(path) { try { return fm.fileExists(path) ? fm.readString(path) : null; } catch (e) { return null; } }
function writeSafe(path, text) { try { fm.writeString(path, text); return fm.readString(path) === text; } catch (e) { return false; } }

// 本体らしいかどうかの確認 + 構文チェック(実行はしない)
function validate(code) {
  if (!code || code.length < 10000) return false;
  if (!code.includes("ライフクエスト") || !code.includes("buildWidget")) return false;
  if (!code.includes("Script.complete")) return false; // 末尾近くにあるので、途中で切れたファイルも見分けられる
  try { new AsyncFunction(code); return true; } catch (e) { return false; }
}

async function getText(url, timeout, headers) {
  const r = new Request(url);
  r.timeoutInterval = timeout;
  if (headers) r.headers = headers;
  const t = await r.loadString();
  return r.response && r.response.statusCode === 200 ? t : null;
}

// いちばん新しい更新の番号(取れなければ null)
async function latestSha() {
  try {
    const t = await getText(API_URL, inWidget ? 3 : 4, { "Accept": "application/vnd.github+json" });
    const sha = t ? JSON.parse(t).sha : null;
    return /^[0-9a-f]{40}$/.test(sha || "") ? sha : null;
  } catch (e) { return null; }
}

// 新しい本体を入れる。ひとつ前の版はバックアップへ
function install(fresh, sha) {
  if (code && code !== fresh && validate(code)) { writeSafe(BAK, code); backup = code; }
  if (!writeSafe(CORE, fresh)) return false;
  if (sha) writeSafe(SHAF, sha); else { try { if (fm.fileExists(SHAF)) fm.remove(SHAF); } catch (e) {} }
  writeSafe(STAMP, String(Date.now()));
  code = fresh;
  return true;
}

async function showError(e) {
  if (inWidget) {
    const w = new ListWidget();
    w.backgroundColor = new Color("#0b0e2b");
    const t = w.addText("ライフクエスト:エラー。タップして開いてみて");
    t.textColor = new Color("#f3f1ff"); t.font = Font.systemFont(13);
    w.refreshAfterDate = new Date(Date.now() + 30 * 60e3);
    Script.setWidget(w);
  } else {
    const a = new Alert();
    a.title = "ライフクエストでエラーが起きました";
    a.message = String(e && e.message ? e.message : e);
    a.addAction("OK");
    await a.present();
  }
}

// ---- 手元の版を読む(壊れていたらバックアップから戻す) ----
let backup = readSafe(BAK);
if (backup && !validate(backup)) backup = null;
let code = readSafe(CORE);
if (code && !validate(code)) { code = backup; if (code) writeSafe(CORE, code); }

// ---- 更新の確認 ----
let last = Number(readSafe(STAMP)) || 0;
if (last > Date.now()) last = 0; // 未来の時刻になっていたら無効
const haveSha = readSafe(SHAF);
const due = !code || Date.now() - last > (inWidget ? 6 * 3600e3 : 0);
const dlTimeout = code ? (inWidget ? 4 : 6) : (inWidget ? 8 : 15);

try {
  if (PINNED_COMMIT) {
    // 固定中:手元がその版でなければ、その版を取る
    if (!code || haveSha !== PINNED_COMMIT) {
      const fresh = await getText(rawUrl(PINNED_COMMIT), dlTimeout);
      if (validate(fresh)) install(fresh, PINNED_COMMIT);
    }
  } else if (due) {
    const sha = await latestSha();
    if (sha && code && sha === haveSha) {
      writeSafe(STAMP, String(Date.now())); // 変わっていない
    } else if (sha) {
      // 番号つきの URL は中身が変わらないので、古いキャッシュをつかまない
      const fresh = await getText(rawUrl(sha), dlTimeout);
      if (validate(fresh)) {
        if (fresh === code) { writeSafe(SHAF, sha); writeSafe(STAMP, String(Date.now())); }
        else install(fresh, sha);
      }
      // 確認に落ちた版は捨てる。時刻を記録しないので、次回また取り直す
    } else {
      // 番号が聞けないとき(混雑など)は main から取る。番号は記録しないので、次回また確認する
      const fresh = await getText(rawUrl("main") + "?t=" + Date.now(), dlTimeout);
      if (validate(fresh) && fresh !== code) install(fresh, null);
    }
  }
} catch (e) {
  // 電波がないときは、前に取ってきた版で動く
}

if (!code && backup) code = backup;

if (!code) {
  if (inWidget) {
    const w = new ListWidget();
    w.backgroundColor = new Color("#0b0e2b");
    const t = w.addText("ライフクエスト:タップして準備");
    t.textColor = new Color("#f3f1ff"); t.font = Font.systemFont(13);
    w.refreshAfterDate = new Date(Date.now() + 30 * 60e3);
    Script.setWidget(w);
  } else {
    const a = new Alert();
    a.title = "ライフクエストを読み込めませんでした";
    a.message = "はじめの1回はインターネットにつながった状態で開いてください。";
    a.addAction("OK");
    await a.present();
  }
  Script.complete();
} else {
  // 取ってきた本体を、このスクリプトの中で動かす(本体の最後で Script.complete() を呼ぶ)
  try {
    await new AsyncFunction(code)();
  } catch (e) {
    if (inWidget && backup && backup !== code) {
      // ウィジェットは表示を作るだけなので、前の版で作り直しても二重には動かない
      try { await new AsyncFunction(backup)(); }
      catch (e2) { await showError(e2); Script.complete(); }
    } else {
      await showError(e);
      Script.complete();
    }
  }
}
