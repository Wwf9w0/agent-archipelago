// Proje ikonları: her oturumun klasöründen projenin kendi uygulama ikonunu bulur,
// küçük bir kopyasını data/icons/ altına koyar ve orada saklar.
// - Yeni oturum geldiğinde ilk kez klasörü görüldüğü an ikon aranır (ek bir adım gerekmez).
// - İkon dosyası değişirse (mtime) kopya yenilenir; proje taşınsa/silinse de son kopya kalır.
// - Yalnızca proje kökü içindeki resim dosyaları okunur; dışarıya hiçbir şey gönderilmez.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ICON_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.ico']);
const ROOT_MARKERS = ['pubspec.yaml', 'package.json', 'project.godot', 'Cargo.toml', 'pyproject.toml', 'go.mod', 'Package.swift', '.git'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'build', 'dist', 'Pods', '.dart_tool', '.next', '.worktrees', 'DerivedData', '.gradle', 'vendor', 'target', '.venv', 'venv', '__pycache__', '.idea', '.vscode', 'coverage', 'tmp', '.cache']);
const TTL = 60_000;
// Flutter şablonunun hazır ikonları (md5). Projede başka ikon varsa bunlar atlanır.
const TEMPLATE_MD5 = new Set([
  '043119ef4faa026ff82bd03f241e5338', '13e9c72ec37fac220397aa819fa1ef2d', '1b3b1538136316263c7092951e923e9d',
  '2247a840b6ee72b8a069208af170e5b1', '2b1452c4c1bda6177b4fbbb832df217f', '36c0d7a7132bdde18898ffdfcfcdc4d2',
  '57838d52c318faff743130c3fcfae0c6', '5b3c0902200ce596e9848f22e1f0fe0e', '6270344430679711b81476e29878caa7',
  '643842917530acf4c5159ae851b0baf2', '665cb5e3c5729da6d639d26eff47a503', '8245359312aea1b0d2412f79a07b0ca5',
  'a0a8db5985280b3679d99a820ae2db79', 'a2f8558fb1d42514111fbbb19fb67314', 'afe1b655b9f32da22f9a4301bb8e6ba8',
  'be8887071dd7ec39cb754d236aa9584f', 'c785f8932297af4acd5f5ccb7630f01c', 'e419d22a37bc40ba185aca1acb6d4ac6',
  'ac9a721a12bbc803b44f645561ecb1e1', '96e752610906ba2a93c65f8abe1645f1', '5dcef449791fa27946b3d35ad8803796',
  // macOS şablonu
  '04e7b6ef05346c70b663ca1d97de3ad5', '0ad44039155424738917502c69667699', '3ded30823804caaa5ccc944067c54a36',
  '8bf511604bc6ed0a6aeb380c5113fdcf', '8e0ae58e362a6636bdfccbc04da2c58c', 'c9becc9105f8cabce934d20c7bfb6aac',
  'dfe2c93d1536ae02f085cc63faa3430e',
]);

// Sık rastlanan, doğrudan bilinen yollar (önce bunlara bakılır)
const CANDIDATES = [
  'ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-83.5x83.5@2x.png',
  'ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-60x60@3x.png',
  'ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-1024x1024@1x.png',
  'macos/Runner/Assets.xcassets/AppIcon.appiconset/app_icon_256.png',
  'macos/Runner/Assets.xcassets/AppIcon.appiconset/app_icon_512.png',
  'store_assets/icons/app_icon_512.png', 'store_assets/icons/app_icon_1024.png',
  'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png', 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.webp',
  'android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png', 'android/app/src/main/res/mipmap-xxhdpi/ic_launcher.webp',
  'app/src/main/res/mipmap-xxxhdpi/ic_launcher.png', 'app/src/main/res/mipmap-xxxhdpi/ic_launcher.webp',
  'assets/icon/icon.png', 'assets/icon/app_icon.png', 'assets/icons/icon.png', 'assets/icon.png', 'assets/app_icon.png', 'assets/images/icon.png',
  'src-tauri/icons/128x128@2x.png', 'src-tauri/icons/icon.png', 'build/icon.png', 'resources/icon.png',
  'icon.svg', 'icon.png',
];
// Web ikonları en sona: Flutter gibi çatılar buraya çoğu zaman şablon ikonu koyar
const WEB_CANDIDATES = [
  'web/icons/Icon-192.png', 'web/icons/Icon-512.png',
  'public/apple-touch-icon.png', 'public/icon.png', 'public/icon.svg', 'public/logo.png', 'public/logo.svg', 'public/logo192.png',
  'app/apple-icon.png', 'app/icon.png', 'app/icon.svg', 'src/app/icon.png', 'src/app/icon.svg',
  'static/apple-touch-icon.png', 'static/favicon.png', 'static/favicon.svg',
  'public/favicon.svg', 'public/favicon.png', 'web/favicon.png', 'public/favicon.ico', 'static/favicon.ico', 'favicon.ico', 'favicon.png', 'favicon.svg',
];

export function createIcons(dataDir) {
  const dir = path.join(dataDir, 'icons');
  const indexFile = path.join(dir, 'index.json');
  fs.mkdirSync(dir, { recursive: true });
  /** kök klasör -> { src, mtime, file, v } */
  let index = {};
  try { index = JSON.parse(fs.readFileSync(indexFile, 'utf8')) || {}; } catch {}
  const saveIndex = () => { try { fs.writeFileSync(indexFile, JSON.stringify(index, null, 1)); } catch {} };
  const mem = new Map(); // cwd -> { at, rec }

  function projectRoot(cwd) {
    const home = process.env.HOME || '/';
    let d = cwd;
    for (let i = 0; i < 8 && d && d !== home && d !== path.dirname(d); i++) {
      if (ROOT_MARKERS.some((m) => fs.existsSync(path.join(d, m)))) return d;
      d = path.dirname(d);
    }
    return cwd;
  }

  /** PNG genişliği (başlıktan) — appiconset içinden uygun boyu seçmek için */
  function pngWidth(f) {
    try {
      const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(24); fs.readSync(fd, b, 0, 24, 0); fs.closeSync(fd);
      return b.toString('ascii', 12, 16) === 'IHDR' ? b.readUInt32BE(16) : 0;
    } catch { return 0; }
  }
  /** bir ikon setinden ~180px civarını (yoksa en büyüğünü) seç */
  function bestOf(files) {
    const sized = files.map((f) => ({ f, w: path.extname(f).toLowerCase() === '.png' ? pngWidth(f) : 512 })).filter((x) => x.w);
    if (!sized.length) return files[0] || null;
    const ok = sized.filter((x) => x.w >= 120).sort((a, b) => a.w - b.w);
    return (ok[0] || sized.sort((a, b) => b.w - a.w)[0]).f;
  }

  /** proje ayar dosyalarında açıkça belirtilmiş ikon yolları (web manifest hariç) */
  function declared(root) {
    const out = [];
    const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
    // Flutter: flutter_launcher_icons
    const pub = read('pubspec.yaml');
    for (const m of pub.matchAll(/^\s*image_path(?:_ios|_android)?:\s*["']?([^"'\n#]+?)["']?\s*$/gm)) out.push(m[1]);
    // Expo / React Native
    for (const f of ['app.json', 'app.config.json']) {
      try { const j = JSON.parse(read(f) || 'null'); const e = j?.expo || j; if (e?.icon) out.push(e.icon); if (e?.ios?.icon) out.push(e.ios.icon); } catch {}
    }
    // Godot
    const gd = read('project.godot').match(/^config\/icon\s*=\s*"res:\/\/([^"]+)"/m);
    if (gd) out.push(gd[1]);
    return out;
  }
  /** web manifest içindeki ikonlar */
  function manifestIcons(root) {
    const out = [];
    const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
    for (const f of ['public/manifest.json', 'public/site.webmanifest', 'public/manifest.webmanifest', 'static/manifest.json', 'web/manifest.json', 'manifest.json']) {
      try {
        const j = JSON.parse(read(f) || 'null');
        const icons = (j?.icons || []).filter((i) => i?.src && !/^https?:|^data:/.test(i.src));
        icons.sort((a, b) => (parseInt(String(b.sizes)) || 0) - (parseInt(String(a.sizes)) || 0));
        const pick = icons.find((i) => (parseInt(String(i.sizes)) || 0) <= 256) || icons[0];
        if (pick) out.push(path.join(path.dirname(f), pick.src.replace(/^\//, '')), pick.src.replace(/^\//, 'public/'));
      } catch {}
    }
    return out;
  }

  /** derinliği sınırlı tarama: *.appiconset ve Android mipmap ikonları */
  function scan(root) {
    const sets = [], mips = [];
    let budget = 4000;
    const walk = (d, depth) => {
      if (depth > 5 || budget <= 0) return;
      let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (--budget <= 0) return;
        if (!e.isDirectory() || SKIP_DIRS.has(e.name) || (e.name.startsWith('.') && e.name !== '.')) continue;
        const p = path.join(d, e.name);
        if (/^AppIcon.*\.appiconset$/.test(e.name)) {
          const files = fs.readdirSync(p).filter((f) => ICON_EXT.has(path.extname(f).toLowerCase())).map((f) => path.join(p, f));
          if (files.length) sets.push(files);
          continue;
        }
        if (/^mipmap-x+hdpi$/.test(e.name)) {
          for (const n of ['ic_launcher.png', 'ic_launcher.webp', 'ic_launcher_round.png', 'ic_launcher_round.webp']) if (fs.existsSync(path.join(p, n))) mips.push(path.join(p, n));
          continue;
        }
        walk(p, depth + 1);
      }
    };
    walk(root, 0);
    const fromSet = sets.length ? bestOf(sets.flat()) : null;
    return [fromSet, ...mips.sort((a, b) => b.length - a.length)].filter(Boolean);
  }

  function discover(root) {
    const realRoot = fs.realpathSync(root);
    const okFile = (f) => {
      try {
        if (!ICON_EXT.has(path.extname(f).toLowerCase())) return null;
        const real = fs.realpathSync(f);
        if (!real.startsWith(realRoot + path.sep)) return null;
        const st = fs.statSync(real);
        return st.isFile() && st.size > 0 && st.size < 8 * 1024 * 1024 ? real : null;
      } catch { return null; }
    };
    const isTemplate = (f) => { try { return TEMPLATE_MD5.has(crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex')); } catch { return false; } };
    let fallback = null;
    const tryList = (list) => {
      for (const f0 of list) {
        const f = okFile(f0);
        if (!f) continue;
        if (!isTemplate(f)) return f;
        fallback ||= f;
      }
      return null;
    };
    const abs = (rels) => rels.map((r) => path.join(root, r));
    return tryList(abs(declared(root))) || tryList(abs(CANDIDATES)) || tryList(scan(root))
      || tryList(abs(manifestIcons(root))) || tryList(abs(WEB_CANDIDATES)) || fallback;
  }

  /** küçük kopya üret: macOS'ta sips ile 160px PNG, olmazsa dosyanın kendisi */
  function makeThumb(src, key) {
    const ext = path.extname(src).toLowerCase();
    for (const old of fs.readdirSync(dir)) if (old.startsWith(key + '.')) try { fs.unlinkSync(path.join(dir, old)); } catch {}
    if (process.platform === 'darwin' && ['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      const out = path.join(dir, `${key}.png`);
      try {
        execFileSync('/usr/bin/sips', ['-s', 'format', 'png', '-Z', '160', src, '--out', out], { stdio: 'ignore', timeout: 8000 });
        if (fs.existsSync(out) && fs.statSync(out).size > 0) return out;
      } catch {}
    }
    const out = path.join(dir, `${key}${ext === '.jpeg' ? '.jpg' : ext}`);
    fs.copyFileSync(src, out);
    return out;
  }

  /** cwd için ikon kaydı: { file, v } ya da null */
  function forCwd(cwd) {
    if (!cwd || !path.isAbsolute(cwd)) return null;
    const hit = mem.get(cwd);
    if (hit && Date.now() - hit.at < (hit.rec ? TTL : TTL * 3)) return hit.rec;
    let rec = null;
    let root = cwd;
    try {
      root = projectRoot(cwd);
      const src = discover(root);
      const prev = index[root];
      if (src) {
        const mtime = Math.round(fs.statSync(src).mtimeMs);
        if (prev && prev.src === src && prev.mtime === mtime && fs.existsSync(prev.file)) rec = prev;
        else {
          const key = crypto.createHash('sha1').update(root).digest('hex').slice(0, 12);
          const file = makeThumb(src, key);
          rec = index[root] = { src, mtime, file, v: mtime.toString(36) };
          saveIndex();
        }
      } else if (prev && fs.existsSync(prev.file)) rec = prev; // kaynak gitti: saklanan son kopyayı kullan
    } catch {
      const prev = index[root];
      if (prev && fs.existsSync(prev.file)) rec = prev;
    }
    mem.set(cwd, { at: Date.now(), rec });
    return rec;
  }

  return { forCwd };
}
