/**
 * deploy.mjs - Cross-platform deployment CLI (Windows + Linux)
 *
 * Usage:
 *   node deploy.mjs [branche]          Execute le fichier de commandes
 *   node deploy.mjs run [branche]      Idem (explicite)
 *   node deploy.mjs deploy <args>      Deploie un dossier directement
 *   node deploy.mjs help               Affiche l'aide
 *
 * Fichiers de commandes: deploy.{branche}.txt, sinon deploy.config.txt.
 * Branche detectee depuis l'argument CLI, GITHUB_REF ou BRANCH.
 */

import { existsSync, readFileSync, readdirSync, cpSync, rmSync, mkdirSync, mkdtempSync, renameSync } from 'fs';
import { join, resolve, basename } from 'path';
import { tmpdir } from 'os';
import { execSync } from 'child_process';
import { createHash } from 'crypto';
import { fileURLToPath } from 'url';

// ===== CLI args & branch =====
const scriptPath = fileURLToPath(import.meta.url);
const rootDir = resolve(process.cwd());
const argv = process.argv.slice(2);
const sub = argv[0] || 'run';
const envBranch = process.env.GITHUB_REF?.replace('refs/heads/', '') || process.env.BRANCH || '';

const branch = sub === 'run'
  ? (argv[1] || envBranch)
  : (sub === 'deploy' || sub === 'help' || sub === '-h' || sub === '--help')
    ? envBranch
    : sub;

const configName = (branch === 'main' || branch === 'master')
  ? 'production'
  : (branch === 'staging' || branch === 'develop')
    ? 'staging'
    : 'development';

// ===== Usage =====
const USAGE = `deploy.mjs - Deploiement cross-platform (Windows + Linux)

Usage:
  node deploy.mjs [branche]          Execute le fichier de commandes
  node deploy.mjs run [branche]      Idem (explicite)
  node deploy.mjs deploy <args>      Deploie un dossier directement
  node deploy.mjs help               Affiche cette aide

Fichiers de commandes (une commande par ligne):
  deploy.<branche>.txt               prioritaire pour la branche courante
  deploy.config.txt                 fallback par defaut
  Branche: argument CLI > GITHUB_REF > env BRANCH

Format des lignes:
  commande                          executee via le shell ; echec = arret du run
  -- commande                       non critique : echec tolere, le run continue
  && commande                       executee seulement si la ligne precedente a reussi
  deploy <args>                     raccourci de "node deploy.mjs deploy <args>"
  # texte                           commentaire ignore
  \${CONFIG}                         substitue par production/staging/development

Sous-commande deploy:
  node deploy.mjs deploy <localDir> <remoteDir> [paths] --url <url> [options]

  <localDir>          dossier local a zipper et envoyer
  <remoteDir>         dossier distant de destination
  [paths]             elements a inclure, separes par ',' (defaut: tout le dossier)
  --url <url>         URL du endpoint (env: DEPLOY_URL)
  --excludes a,b      elements a exclure, separes par ','
  -h, --header <k:v>  en-tete HTTP custom envoye sur chaque requete
                      repetable, ou plusieurs separes par ',' (env: DEPLOY_HEADER)
                      ex: -h "X-File-Auth: <sha256(user:pass)>"
                      ex: -h "X-File-Auth: <hash>","Authorization: Basic <b64>"

Exemples de lignes dans deploy.config.txt:
  echo Building project...
  deploy ./dist /www app.js,index.html --url https://exemple.com/file.php
  deploy ./front /tools --url https://exemple.com/file.php --excludes node_modules,dist
  deploy ./front /tools --url https://exemple.com/file.php -h "X-File-Auth: <hash>"
  -- pnpm run lint        # non critique : echec tolere, le run continue
  && pnpm run build       # lance seulement si la ligne precedente a reussi
`;

// ===== Helpers =====
function log(icon, msg) {
  console.log(`${icon}  ${msg}`);
}

// ===== Dedicated temp dir (all zips + staging live here, never in cwd) =====
let deployTmpDir = null;
function getDeployTmpDir() {
  if (!deployTmpDir) {
    deployTmpDir = mkdtempSync(join(tmpdir(), 'deploy-'));
    log('📁', `Temp dir: ${deployTmpDir}`);
  }
  return deployTmpDir;
}

// Cleanup on exit covers every path: success, errors and process.exit() calls
process.on('exit', () => {
  if (deployTmpDir) {
    try {
      rmSync(deployTmpDir, { recursive: true, force: true });
    } catch {}
  }
});

function createZip(sourceDir, outputFile, paths = null, excludes = []) {
  const isWindows = process.platform === 'win32';
  const needsFilter = (paths && paths.length > 0) || (excludes && excludes.length > 0);

  // Sans filtre: zipper directement le dossier source
  if (!needsFilter) {
    if (isWindows) {
      execSync(`zipper "${sourceDir}" "${outputFile}"`, { stdio: 'inherit' });
    } else {
      execSync(`zip -r "${outputFile}" .`, { cwd: sourceDir, stdio: 'inherit' });
    }
    return;
  }

  // Avec filtre: copier les éléments retenus vers un dossier temp, puis zipper
  const tmpDir = join(getDeployTmpDir(), '.deploy-tmp-' + Date.now());
  mkdirSync(tmpDir, { recursive: true });

  const itemsToCopy = (paths && paths.length > 0)
    ? paths
    : readdirSync(sourceDir).filter(item => !excludes.includes(item));

  for (const item of itemsToCopy) {
    const src = join(sourceDir, item);
    if (existsSync(src)) {
      cpSync(src, join(tmpDir, item), { recursive: true });
    }
  }

  try {
    if (isWindows) {
      execSync(`zipper "${tmpDir}" "${outputFile}"`, { stdio: 'inherit' });
    } else {
      execSync(`zip -r "${outputFile}" .`, { cwd: tmpDir, stdio: 'inherit' });
    }

    // zipper.exe peut créer le zip dans le dossier source au lieu du chemin absolu
    if (!existsSync(outputFile)) {
      const zipInTmp = join(tmpDir, basename(outputFile));
      if (existsSync(zipInTmp)) {
        renameSync(zipInTmp, outputFile);
      } else {
        // Chercher un .zip dans tmpDir
        const zips = readdirSync(tmpDir).filter(f => f.endsWith('.zip'));
        if (zips.length > 0) {
          renameSync(join(tmpDir, zips[0]), outputFile);
        }
      }
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ===== Chunked upload =====
const CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB

/**
 * Upload a single chunk to {url}/write
 * POST multipart/form-data: file=<binary>, path=<relative>, add=0/1, mkdirs=0/1
 */
function uploadChunk(url, chunkData, remotePath, add, extraHeaders = null) {
  return new Promise((resolvePromise, reject) => {
    import('https').then((https) => {
      import('http').then((http) => {
        const urlObj = new URL(url);
        // Append /write to the URL
        let basePath = urlObj.pathname.replace(/\/$/, '');
        const uploadUrl = new URL(url);
        uploadUrl.pathname = basePath + '/write';

        const isHttps = uploadUrl.protocol === 'https:';
        const mod = isHttps ? https.default : http.default;

        const boundary = '----FormBoundary' + createHash('md5').update(String(Date.now() + Math.random())).digest('hex');
        const parts = [];

        function addField(name, value) {
          parts.push(Buffer.from(`--${boundary}\r\n`));
          parts.push(Buffer.from(`Content-Disposition: form-data; name="${name}"\r\n\r\n`));
          parts.push(Buffer.from(`${value}\r\n`));
        }

        function addFile(name, filename, data) {
          parts.push(Buffer.from(`--${boundary}\r\n`));
          parts.push(Buffer.from(`Content-Disposition: form-data; name="${name}"; filename="${filename}"\r\n`));
          parts.push(Buffer.from(`Content-Type: application/octet-stream\r\n\r\n`));
          parts.push(data);
          parts.push(Buffer.from(`\r\n`));
        }

        // Fields: path, add, mkdirs
        addField('path', remotePath);
        addField('add', add);
        addField('mkdirs', '1');

        // File chunk
        addFile('file', 'chunk.bin', chunkData);

        parts.push(Buffer.from(`--${boundary}--\r\n`));
        const body = Buffer.concat(parts);

        const options = {
          hostname: uploadUrl.hostname,
          port: uploadUrl.port || (isHttps ? 443 : 80),
          path: uploadUrl.pathname + uploadUrl.search,
          method: 'POST',
          headers: {
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'Content-Length': body.length,
          },
        };

        if (extraHeaders) {
          for (const [k, v] of Object.entries(extraHeaders)) options.headers[k] = v;
        }

        const req = mod.request(options, (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            const ok = res.statusCode >= 200 && res.statusCode < 300;
            log(ok ? '✅' : '❌', `Response ${res.statusCode}: ${data.substring(0, 200)}`);
            resolvePromise(ok ? 0 : 1);
          });
        });

        req.on('error', (err) => {
          log('❌', `Upload error: ${err.message}`);
          reject(err);
        });

        req.write(body);
        req.end();
      });
    });
  });
}

/**
 * Upload a file with chunking if > 2MB.
 * Splits into 2MB chunks and sends to {url}/write:
 *   - First chunk: add=0 (creates the file)
 *   - Subsequent chunks: add=1 (appends to the file)
 */
async function uploadFileChunked(file, url, remotePath, extraHeaders = null) {
  const fileData = readFileSync(file);
  const fileSize = fileData.length;
  const totalChunks = Math.ceil(fileSize / CHUNK_SIZE);

  log('📦', `File size: ${(fileSize / 1024 / 1024).toFixed(2)} MB → ${totalChunks} chunk(s)`);

  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, fileSize);
    const chunkData = fileData.subarray(start, end);
    const add = i === 0 ? 0 : 1;

    log('🚀', `Chunk ${i + 1}/${totalChunks} (${(chunkData.length / 1024).toFixed(0)} KB, add=${add})`);

    const result = await uploadChunk(url, chunkData, remotePath, add, extraHeaders);
    if (result !== 0) {
      log('❌', `Failed at chunk ${i + 1}/${totalChunks}`);
      return 1;
    }
  }

  return 0;
}

// ===== POST JSON request helper =====
function postJson(url, body, extraHeaders = null) {
  return new Promise((resolvePromise, reject) => {
    import('https').then((https) => {
      import('http').then((http) => {
        const urlObj = new URL(url);
        const isHttps = urlObj.protocol === 'https:';
        const mod = isHttps ? https.default : http.default;

        const data = JSON.stringify(body);

        const options = {
          hostname: urlObj.hostname,
          port: urlObj.port || (isHttps ? 443 : 80),
          path: urlObj.pathname + urlObj.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(data),
          },
        };

        if (extraHeaders) {
          for (const [k, v] of Object.entries(extraHeaders)) options.headers[k] = v;
        }

        const req = mod.request(options, (res) => {
          let respData = '';
          res.on('data', (chunk) => (respData += chunk));
          res.on('end', () => {
            const ok = res.statusCode >= 200 && res.statusCode < 300;
            log(ok ? '✅' : '❌', `Response ${res.statusCode}: ${respData.substring(0, 200)}`);
            resolvePromise(ok ? 0 : 1);
          });
        });

        req.on('error', (err) => {
          log('❌', `Request error: ${err.message}`);
          reject(err);
        });

        req.write(data);
        req.end();
      });
    });
  });
}

/**
 * Unzip a remote archive: POST /unzip {zipPath, dest}
 */
async function unzipRemote(url, zipPath, dest, extraHeaders = null) {
  const unzipUrl = url.replace(/\/$/, '') + '/unzip';
  log('📂', `Unzipping ${zipPath} → ${dest}`);
  return postJson(unzipUrl, { zipPath, dest }, extraHeaders);
}

/**
 * Delete a remote file: POST /delete {path}
 */
async function deleteRemote(url, path, extraHeaders = null) {
  const deleteUrl = url.replace(/\/$/, '') + '/delete';
  log('🗑️', `Deleting ${path}`);
  return postJson(deleteUrl, { path }, extraHeaders);
}

// ===== Single deployment (zip → upload → unzip → delete) =====
async function runDeploy({ localDir, remoteDir, url, paths = null, excludes = [], extraHeaders = null }) {
  const absLocal = resolve(rootDir, localDir);

  log('------------------------------------------', '');
  log('📦', `Deploy: ${localDir} → ${url}`);
  log('   ', `Remote: ${remoteDir}`);
  if (paths && paths.length) log('   ', `Paths: ${paths.join(', ')}`);
  if (excludes.length) log('   ', `Excludes: ${excludes.join(', ')}`);

  if (!existsSync(absLocal)) {
    log('❌', `Directory not found: ${absLocal}`);
    return 1;
  }

  const zipName = `deploy-${basename(absLocal)}.zip`;
  const zipPath = join(getDeployTmpDir(), zipName);
  log('📦', 'Zipping...');
  createZip(absLocal, zipPath, paths, excludes);
  log('✅', `Created: ${zipPath}`);

  // Remote path: {remoteDir}/{zipName}
  const remotePath = remoteDir === '/' ? `/${zipName}` : `${remoteDir}/${zipName}`;

  log('🚀', `Uploading to ${url}/write`);
  log('   ', `Remote path: ${remotePath}`);
  try {
    if (await uploadFileChunked(zipPath, url, remotePath, extraHeaders) !== 0) return 1;
    if (await unzipRemote(url, remotePath, remoteDir, extraHeaders) !== 0) return 1;
    if (await deleteRemote(url, remotePath, extraHeaders) !== 0) return 1;
  } finally {
    // Nettoyer le zip local quoi qu'il arrive
    rmSync(zipPath, { force: true });
  }

  log('✅', 'Deploy complete');
  return 0;
}

// ===== deploy subcommand =====
// deploy <localDir> <remoteDir> [paths.csv] --url <url> [--excludes a,b] [-h "Name: Value"]
async function deployMode(args) {
  const pos = [];
  let url = null, excludesCsv = null;
  const headerArgs = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--url') url = args[++i];
    else if (a === '--excludes') excludesCsv = args[++i];
    else if (a === '-h' || a === '--header') headerArgs.push(args[++i]);
    else if (a === 'help' || a === '--help') { console.log(USAGE); return 0; }
    else pos.push(a);
  }

  const [localDir, remoteDir, pathsCsv] = pos;
  url = url || process.env.DEPLOY_URL;

  if (!localDir || !remoteDir || !url) {
    log('❌', 'Missing required arguments');
    console.log(USAGE);
    return 1;
  }

  const paths = pathsCsv ? pathsCsv.split(',').map(s => s.trim()).filter(Boolean) : null;
  const excludes = excludesCsv ? excludesCsv.split(',').map(s => s.trim()).filter(Boolean) : [];

  // En-têtes custom : -h répétable, et chaque valeur peut en contenir
  // plusieurs séparées par des virgules — "H1: v1","H2: v2" arrive ici
  // comme "H1: v1,H2: v2" après parsing shell (env DEPLOY_HEADER idem)
  const rawHeaders = headerArgs.length
    ? headerArgs
    : (process.env.DEPLOY_HEADER ? [process.env.DEPLOY_HEADER] : []);
  let extraHeaders = null;
  for (const hRaw of rawHeaders) {
    for (const part of String(hRaw).split(',')) {
      const h = part.trim().replace(/^"|"$/g, '');
      if (!h) continue;
      const ci = h.indexOf(':');
      if (ci <= 0) {
        log('❌', `Header invalide (attendu "Name: Value") : ${h}`);
        return 1;
      }
      (extraHeaders ??= {})[h.slice(0, ci).trim()] = h.slice(ci + 1).trim();
    }
  }

  return runDeploy({ localDir, remoteDir, url, paths, excludes, extraHeaders });
}

// ===== Commands file runner =====
function loadCommandsFile() {
  if (branch) {
    const branchFile = join(rootDir, `deploy.${branch}.txt`);
    if (existsSync(branchFile)) {
      log('📄', `Using commands: deploy.${branch}.txt`);
      return readFileSync(branchFile, 'utf-8');
    }
  }

  const defaultFile = join(rootDir, 'deploy.config.txt');
  if (existsSync(defaultFile)) {
    log('📄', 'Using commands: deploy.config.txt (default)');
    return readFileSync(defaultFile, 'utf-8');
  }

  log('❌', 'No commands file found (deploy.{branche}.txt or deploy.config.txt)');
  process.exit(1);
}

function runCommandsFile(text) {
  const lines = text.split('\n');
  let prevOk = false;
  let ran = 0;
  let skipped = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    // Préfixes: "-- " = non critique, "&& " = dépend de la ligne précédente
    let cmd = line;
    let ignoreError = false;
    let dependsOnPrev = false;
    for (;;) {
      if (cmd === '&&' || cmd.startsWith('&& ')) { dependsOnPrev = true; cmd = cmd.slice(2).trim(); }
      else if (cmd === '--' || cmd.startsWith('-- ')) { ignoreError = true; cmd = cmd.slice(2).trim(); }
      else break;
    }
    if (!cmd) continue;

    if (dependsOnPrev && !prevOk) {
      skipped++;
      prevOk = false;
      log('⏭️', `Skipped (previous failed): ${cmd}`);
      continue;
    }

    // Sucre: "deploy ..." -> "node deploy.mjs deploy ..."
    let shellCmd = cmd;
    if (cmd === 'deploy' || cmd.startsWith('deploy ')) {
      shellCmd = `"${process.execPath}" "${scriptPath}" ${cmd}`;
    }

    // Substitue ${CONFIG} par le nom de config réel
    shellCmd = shellCmd.replace(/\$\{CONFIG\}/g, configName);
    log('🔨', `Running: ${cmd}${ignoreError ? ' (non-critical)' : ''}`);

    try {
      execSync(shellCmd, { cwd: rootDir, stdio: 'inherit' });
      ran++;
      prevOk = true;
    } catch {
      if (ignoreError) {
        log('⚠️', `Command failed (ignored): ${cmd}`);
        prevOk = false;
      } else {
        log('❌', `Command failed: ${cmd}`);
        log('🛑', 'Aborted (fail-fast) - following commands were not executed');
        process.exit(1);
      }
    }
  }

  if (skipped) log('⏭️', `${skipped} command(s) skipped`);
  return ran;
}

// ===== Main =====
async function main() {
  if (sub === 'help' || sub === '-h' || sub === '--help') {
    console.log(USAGE);
    return;
  }

  if (sub === 'deploy') {
    const code = await deployMode(argv.slice(1));
    if (code !== 0) process.exit(code);
    return;
  }

  // ===== Run mode =====
  log('==========================================', '');
  log('  Branch:   ', branch || '(local)');
  log('  Config:   ', configName);
  log('==========================================', '');

  const text = loadCommandsFile();
  const ran = runCommandsFile(text);

  log('==========================================', '');
  log('✅', `Done: ${ran} command(s) executed`);
}

main().catch((err) => {
  log('❌', `Fatal error: ${err.message}`);
  process.exit(1);
});
