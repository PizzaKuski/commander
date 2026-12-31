// Fetches the Python that ships inside the app, so Claude can change Word, Excel, PowerPoint and PDF
// files on any computer. Usage: node scripts/get-python.js [linux|mac] [x64|arm64]
const { execFileSync } = require('child_process'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const RELEASE = '20261215', VERSION = '3.13.18';
const BUILDS = { // target, checksum, platforms its libraries may be built for
  'linux-x64': ['x86_64-unknown-linux-gnu', 'ff74eb4cbfedf13968cb04545b4626bbcd1c05bf976f7dbaa625cb5143ef44b7', ['manylinux_2_28_x86_64', 'manylinux_2_17_x86_64', 'manylinux2014_x86_64']],
  'linux-arm64': ['aarch64-unknown-linux-gnu', '6ba18019c976442543df14609e3c8d32943a85dff417900cea3fc9290a61748d', ['manylinux_2_28_aarch64', 'manylinux_2_17_aarch64', 'manylinux2014_aarch64']],
  'mac-x64': ['x86_64-apple-darwin', 'f42a1c210e73a27dcbecb5bafc0ef6733b5d9f2606c73fc714ecef3e3428cfc0', ['macosx_10_13_x86_64', 'macosx_10_13_universal2', 'macosx_10_9_universal2', 'macosx_10_12_x86_64', 'macosx_11_0_x86_64']],
  'mac-arm64': ['aarch64-apple-darwin', 'd48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8', ['macosx_11_0_arm64', 'macosx_10_13_universal2', 'macosx_10_9_universal2']]
};
const LIBRARIES = [
  'et-xmlfile==2.0.0',
  'lxml==6.2.1',
  'openpyxl==3.1.5',
  'pillow==13.0.0',
  'pypdf==7.4.2',
  'python-docx==1.2.0',
  'python-pptx==1.0.2',
  'typing-extensions==4.16.0',
  'xlsxwriter==3.3.8'
];
const vendor = path.join(__dirname, '../vendor'), host = (process.platform === 'darwin' ? 'mac' : 'linux') + '-' + process.arch;
const wanted = (process.argv[2] || host.split('-')[0]) + '-' + (process.argv[3] || process.arch);

async function unpack(name, dir) {
  const [target, checksum] = BUILDS[name];
  const url = `https://github.com/astral-sh/python-build-standalone/releases/download/${RELEASE}/cpython-${VERSION}+${RELEASE}-${target}-install_only_stripped.tar.gz`;
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
  const data = Buffer.from(await r.arrayBuffer());
  if (crypto.createHash('sha256').update(data).digest('hex') !== checksum) throw new Error('Wrong checksum for ' + url);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  execFileSync('tar', ['-xzf', '-', '--strip-components=1', '-C', dir], { input: data });
}

(async () => {
  if (!BUILDS[wanted]) throw new Error('Unknown computer type: ' + wanted);
  const dir = path.join(vendor, 'python-' + wanted), helper = path.join(vendor, 'helper'), lib = path.join(dir, 'lib/python3.13');
  await unpack(wanted, dir);
  if (wanted !== host) await unpack(host, helper); // a Python that runs here installs the libraries
  execFileSync(path.join(wanted === host ? dir : helper, 'bin/python3'), ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '--no-compile', '--no-deps', '--only-binary=:all:', '--python-version', '3.13',
    ...BUILDS[wanted][2].flatMap(p => ['--platform', p]), '--target', path.join(lib, 'site-packages'), '--upgrade', ...LIBRARIES], { stdio: 'inherit' });
  fs.rmSync(helper, { recursive: true, force: true });
  // Leave out what Claude doesn't need for documents.
  for (const p of ['include', 'share', 'lib/pkgconfig', ...fs.readdirSync(path.join(dir, 'lib')).filter(n => /^(tcl|tk|itcl|thread|libtcl|libtk)/.test(n)).map(n => 'lib/' + n)]) fs.rmSync(path.join(dir, p), { recursive: true, force: true });
  for (const p of ['test', 'idlelib', 'tkinter', 'turtledemo', 'ensurepip', 'lib2to3', 'site-packages/pip', 'site-packages/bin']) fs.rmSync(path.join(lib, p), { recursive: true, force: true });
  for (const n of fs.readdirSync(lib)) if (n.startsWith('config-')) fs.rmSync(path.join(lib, n), { recursive: true, force: true });
  for (const n of fs.readdirSync(path.join(dir, 'bin'))) if (!/^python3(\.13)?$/.test(n)) fs.rmSync(path.join(dir, 'bin', n));
  console.log('Python is ready in ' + path.relative(process.cwd(), dir));
})().catch(e => { console.error(e.message); process.exit(1); });
