'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const HYPERFRAMES_VERSION = '0.7.54';
const DEFAULT_DURATION = 12;
const DEFAULT_TIMEOUT_MS = 180_000;
const VIDEO = Object.freeze({ width: 1080, height: 1920, fps: 30 });

class CliError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.details = details;
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateInput(value) {
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  if (!isObject(value)) return [{ field: '$', message: 'must be a JSON object' }];
  const allowed = new Set(['story', 'assets', 'audioPath', 'outputPath', 'durationSeconds']);
  for (const key of Object.keys(value)) if (!allowed.has(key)) add(key, 'is not allowed');

  if (!isObject(value.story)) add('story', 'must be an object');
  else {
    const storyAllowed = new Set(['title', 'hook', 'narration', 'captions']);
    for (const key of Object.keys(value.story)) if (!storyAllowed.has(key)) add(`story.${key}`, 'is not allowed');
    for (const [key, max] of [['title', 120], ['hook', 240], ['narration', 2000]]) {
      const text = value.story[key];
      if (typeof text !== 'string' || !text.trim()) add(`story.${key}`, 'must be a non-empty string');
      else if (text.length > max) add(`story.${key}`, `must be at most ${max} characters`);
    }
    if (!Array.isArray(value.story.captions) || value.story.captions.length < 1 || value.story.captions.length > 12) {
      add('story.captions', 'must contain 1-12 captions');
    } else {
      value.story.captions.forEach((caption, i) => {
        if (typeof caption === 'string') {
          if (!caption.trim() || caption.length > 180) add(`story.captions[${i}]`, 'must be 1-180 characters');
          return;
        }
        if (!isObject(caption)) return add(`story.captions[${i}]`, 'must be a string or timed caption object');
        const keys = new Set(['text', 'start', 'end']);
        for (const key of Object.keys(caption)) if (!keys.has(key)) add(`story.captions[${i}].${key}`, 'is not allowed');
        if (typeof caption.text !== 'string' || !caption.text.trim() || caption.text.length > 180) add(`story.captions[${i}].text`, 'must be 1-180 characters');
        if (!Number.isFinite(caption.start) || caption.start < 0 || caption.start > 20) add(`story.captions[${i}].start`, 'must be between 0 and 20');
        if (!Number.isFinite(caption.end) || caption.end <= 0 || caption.end > 20) add(`story.captions[${i}].end`, 'must be above 0 and at most 20');
        if (Number.isFinite(caption.start) && Number.isFinite(caption.end) && caption.end <= caption.start) add(`story.captions[${i}].end`, 'must be greater than start');
      });
    }
  }

  if (!Array.isArray(value.assets) || value.assets.length < 1 || value.assets.length > 3) add('assets', 'must contain 1-3 media assets');
  else value.assets.forEach((asset, i) => {
    if (typeof asset === 'string') {
      if (!asset.trim()) add(`assets[${i}]`, 'path must not be empty');
      return;
    }
    if (!isObject(asset)) return add(`assets[${i}]`, 'must be a path string or asset object');
    const keys = new Set(['path', 'type', 'fit']);
    for (const key of Object.keys(asset)) if (!keys.has(key)) add(`assets[${i}].${key}`, 'is not allowed');
    if (typeof asset.path !== 'string' || !asset.path.trim()) add(`assets[${i}].path`, 'must be a non-empty string');
    if (asset.type !== undefined && !['image', 'video'].includes(asset.type)) add(`assets[${i}].type`, 'must be image or video');
    if (asset.fit !== undefined && !['cover', 'contain'].includes(asset.fit)) add(`assets[${i}].fit`, 'must be cover or contain');
  });

  if (value.audioPath !== undefined && value.audioPath !== null && (typeof value.audioPath !== 'string' || !value.audioPath.trim())) add('audioPath', 'must be a path string or null');
  if (typeof value.outputPath !== 'string' || !/\.mp4$/i.test(value.outputPath)) add('outputPath', 'must be an .mp4 path');
  if (value.durationSeconds !== undefined && (!Number.isFinite(value.durationSeconds) || value.durationSeconds < 5 || value.durationSeconds > 20)) add('durationSeconds', 'must be between 5 and 20 seconds');
  const duration = Number.isFinite(value.durationSeconds) ? value.durationSeconds : DEFAULT_DURATION;
  if (Array.isArray(value.story?.captions)) value.story.captions.forEach((caption, i) => {
    if (isObject(caption) && Number.isFinite(caption.end) && caption.end > duration) add(`story.captions[${i}].end`, 'must not exceed durationSeconds');
  });
  return errors;
}

function readInput(inputPath) {
  const absolute = path.resolve(inputPath);
  let data;
  try { data = JSON.parse(fs.readFileSync(absolute, 'utf8')); }
  catch (error) { throw new CliError('INPUT_READ_FAILED', `Cannot read input JSON: ${error.message}`, { inputPath: absolute }); }
  const errors = validateInput(data);
  if (errors.length) throw new CliError('VALIDATION_FAILED', 'Input failed validation', { errors });
  return { data, inputPath: absolute, baseDir: path.dirname(absolute) };
}

function normalizeInput(data, baseDir) {
  const duration = data.durationSeconds ?? DEFAULT_DURATION;
  const assets = data.assets.map((item) => {
    const asset = typeof item === 'string' ? { path: item } : item;
    const absolutePath = path.resolve(baseDir, asset.path);
    const extension = path.extname(absolutePath).toLowerCase();
    const type = asset.type || (['.mp4', '.mov', '.webm', '.m4v'].includes(extension) ? 'video' : 'image');
    return { ...asset, type, fit: asset.fit || 'cover', absolutePath };
  });
  const captions = data.story.captions.map((caption, index, list) => {
    if (typeof caption !== 'string') return { ...caption };
    const usableStart = 2.4;
    const slice = Math.max(0.5, (duration - usableStart - 0.6) / list.length);
    const start = usableStart + index * slice;
    return { text: caption, start: +start.toFixed(3), end: +Math.min(duration, start + slice).toFixed(3) };
  });
  return {
    story: { ...data.story, captions }, assets,
    audioPath: data.audioPath ? path.resolve(baseDir, data.audioPath) : null,
    outputPath: path.resolve(baseDir, data.outputPath), duration,
    ...VIDEO
  };
}

function inspectFiles(model) {
  const files = model.assets.map((asset, index) => ({ field: `assets[${index}]`, path: asset.absolutePath, exists: fs.existsSync(asset.absolutePath), type: asset.type }));
  if (model.audioPath) files.push({ field: 'audioPath', path: model.audioPath, exists: fs.existsSync(model.audioPath), type: 'audio' });
  return files;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function fileUrl(filePath) {
  return encodeURI(`file:///${path.resolve(filePath).replace(/\\/g, '/')}`).replace(/#/g, '%23');
}

function browserMediaUrl(projectUrl, absolutePath) {
  return projectUrl ? encodeURI(projectUrl).replace(/#/g, '%23') : fileUrl(absolutePath);
}

function constellaReelLockup(duration) {
  return `<div class="track brand" data-start="0" data-duration="${duration}" data-track-index="2">
    <svg class="brand-mark" viewBox="0 0 128 128" aria-hidden="true">
      <g fill="none" stroke-linecap="round" stroke-width="3.2">
        <path d="M45 17A50 50 0 0 0 17 51" stroke="#B8A7FF"/>
        <path d="M78 18A50 50 0 0 1 111 58" stroke="#2563FF"/>
        <path d="M111 84A50 50 0 0 1 59 112" stroke="#2563FF"/>
        <path d="M34 105A50 50 0 0 1 17 77" stroke="#B8A7FF"/>
        <path d="M61 30L49 65 38 97M29 64L96 73" stroke="#F7F8FA"/>
      </g>
      <circle cx="64" cy="16" r="10" fill="#F7F8FA" stroke="#0B132B" stroke-width="3"/>
      <circle cx="16" cy="64" r="9" fill="#B8A7FF" stroke="#0B132B" stroke-width="3"/>
      <circle cx="110" cy="72" r="9" fill="#2563FF" stroke="#0B132B" stroke-width="3"/>
      <circle cx="46" cy="110" r="9" fill="#B8A7FF" stroke="#0B132B" stroke-width="3"/>
    </svg>
    <div><div class="brand-name">Constella</div><div class="brand-tagline">One assistant. A constellation of agents.</div></div>
  </div>`;
}

function buildComposition(model, options = {}) {
  const fallback = Boolean(options.fallback);
  const d = model.duration;
  const segments = model.assets.map((asset, index) => {
    const start = +(index * d / model.assets.length).toFixed(3);
    const end = +((index + 1) * d / model.assets.length).toFixed(3);
    const source = escapeHtml(browserMediaUrl(asset.projectUrl, asset.absolutePath));
    const media = asset.type === 'video'
      ? `<video src="${source}" style="object-fit:${asset.fit}" data-start="${start}" data-duration="${+(end - start).toFixed(3)}" data-volume="0" muted playsinline preload="auto"></video>`
      : `<img src="${source}" style="object-fit:${asset.fit}" alt="" />`;
    return `<section class="track media media-${index}" data-start="${start}" data-duration="${+(end - start).toFixed(3)}" data-track-index="0"><div class="shade"></div>${media}</section>`;
  }).join('\n');
  const captions = model.story.captions.map((caption, index) => `<div class="track caption" data-start="${caption.start}" data-duration="${+(caption.end - caption.start).toFixed(3)}" data-track-index="3"><span class="counter">0${index + 1}</span>${escapeHtml(caption.text)}</div>`).join('\n');
  const audio = model.audioPath ? `<audio src="${escapeHtml(browserMediaUrl(model.audioProjectUrl, model.audioPath))}" data-start="0" data-duration="${d}" data-volume="1"></audio>` : '';
  const mediaMarkup = fallback ? '<div class="track fallback-art" data-start="0" data-duration="' + d + '" data-track-index="0"><div class="orb one"></div><div class="orb two"></div></div>' : segments;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(model.story.title)}</title>
<style>
*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#0B132B}body{font-family:Inter,Arial,Helvetica,sans-serif}.reel{position:relative;width:1080px;height:1920px;overflow:hidden;color:#F7F8FA;background:#0B132B}.track{position:absolute}.media{inset:0}.media img,.media video{width:100%;height:100%;object-fit:cover}.shade{position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,rgba(11,19,43,.32),rgba(11,19,43,.08) 36%,rgba(11,19,43,.94) 82%,#0B132B)}.grid{inset:0;z-index:2;opacity:.62;background-image:radial-gradient(circle at 116% 14%,transparent 0 330px,rgba(37,99,255,.28) 332px 335px,transparent 337px),radial-gradient(circle at -12% 76%,transparent 0 250px,rgba(184,167,255,.2) 252px 255px,transparent 257px)}.brand{z-index:4;left:72px;top:64px;display:flex;align-items:center;gap:18px}.brand-mark{display:block;width:82px;height:82px;filter:drop-shadow(0 10px 28px rgba(0,0,0,.22))}.brand-name{font-size:40px;line-height:1;font-weight:500;letter-spacing:-.035em}.brand-tagline{margin-top:9px;color:#B8A7FF;font-size:17px;line-height:1.1;font-weight:500;letter-spacing:.025em}.title{z-index:4;left:72px;right:72px;top:244px}.kicker{color:#B8A7FF;font-size:30px;font-weight:800;letter-spacing:.15em;text-transform:uppercase}.title h1{margin:24px 0 0;max-width:900px;font-size:92px;line-height:.96;letter-spacing:-.052em;text-shadow:0 5px 32px rgba(11,19,43,.55)}.hook{z-index:4;left:72px;right:72px;bottom:472px;padding:30px 34px;border-left:8px solid #2563FF;background:rgba(11,19,43,.8);font-size:42px;line-height:1.22;font-weight:700}.caption{z-index:5;left:72px;right:72px;bottom:178px;min-height:176px;padding:38px 40px 34px 116px;border:2px solid rgba(123,132,148,.55);border-radius:30px;background:rgba(11,19,43,.94);font-size:43px;line-height:1.18;font-weight:800;box-shadow:0 24px 80px rgba(11,19,43,.42)}.counter{position:absolute;left:34px;top:42px;color:#B8A7FF;font-size:27px;letter-spacing:.08em}.rule{z-index:5;left:72px;right:72px;bottom:104px;height:6px;border-radius:4px;background:linear-gradient(90deg,#3B38C1 0 36%,#2563FF 36% 72%,rgba(247,248,250,.22) 72%)}.fallback-art{inset:0;background:radial-gradient(circle at 76% 18%,#3B38C1 0,#171D57 27%,#0B132B 64%,#0B132B 100%)}.orb{position:absolute;border-radius:50%;filter:blur(4px)}.orb.one{width:620px;height:620px;right:-180px;top:320px;background:rgba(184,167,255,.2)}.orb.two{width:440px;height:440px;left:-120px;bottom:390px;background:rgba(37,99,255,.15)}
</style></head><body><main class="reel" data-composition-id="relaycrew-reel" data-width="1080" data-height="1920" data-duration="${d}" data-fps="30">
${mediaMarkup}<div class="track grid" data-start="0" data-duration="${d}" data-track-index="1"></div>${constellaReelLockup(d)}
<header class="track title" data-start="0" data-duration="${Math.min(5, d)}" data-track-index="2"><div class="kicker">Build bulletin</div><h1>${escapeHtml(model.story.title)}</h1></header>
<div class="track hook" data-start="0.6" data-duration="${Math.max(.5, Math.min(4.8, d - .6))}" data-track-index="3">${escapeHtml(model.story.hook)}</div>${captions}<div class="track rule" data-start="0" data-duration="${d}" data-track-index="4"></div>${audio}</main></body></html>`;
}

function hashModel(model) {
  const stable = JSON.stringify({ story: model.story, assets: model.assets.map(({ absolutePath, type, fit }) => ({ absolutePath, type, fit })), audioPath: model.audioPath, duration: model.duration, video: VIDEO });
  return crypto.createHash('sha256').update(stable).digest('hex').slice(0, 16);
}

function prepareArtifacts(model) {
  const buildId = hashModel(model);
  const workDir = path.join(ROOT, '.relaycrew-work', buildId);
  fs.mkdirSync(workDir, { recursive: true });
  const projectMediaDir = path.join(workDir, 'assets');
  fs.mkdirSync(projectMediaDir, { recursive: true });
  const projectFiles = [];
  const projectAssets = model.assets.map((asset, index) => {
    const extension = path.extname(asset.absolutePath).toLowerCase() || '.bin';
    const fileName = `asset-${String(index + 1).padStart(2, '0')}${extension}`;
    const targetPath = path.join(projectMediaDir, fileName);
    if (fs.existsSync(asset.absolutePath)) fs.copyFileSync(asset.absolutePath, targetPath);
    projectFiles.push({ sourcePath: asset.absolutePath, targetPath, projectUrl: `assets/${fileName}`, type: asset.type });
    return { ...asset, projectUrl: `assets/${fileName}` };
  });
  let audioProjectUrl = null;
  if (model.audioPath) {
    const extension = path.extname(model.audioPath).toLowerCase() || '.mp3';
    const fileName = `narration${extension}`;
    const targetPath = path.join(projectMediaDir, fileName);
    if (fs.existsSync(model.audioPath)) fs.copyFileSync(model.audioPath, targetPath);
    audioProjectUrl = `assets/${fileName}`;
    projectFiles.push({ sourcePath: model.audioPath, targetPath, projectUrl: audioProjectUrl, type: 'audio' });
  }
  const projectModel = { ...model, assets: projectAssets, audioProjectUrl };
  // HyperFrames renders a project directory and discovers its root composition
  // from index.html. Keeping each deterministic build in its own directory also
  // makes relative media resolution and repeated renders predictable.
  const compositionPath = path.join(workDir, 'index.html');
  const fallbackCompositionPath = path.join(workDir, 'fallback.html');
  const planPath = path.join(workDir, 'render-plan.json');
  fs.writeFileSync(compositionPath, buildComposition(projectModel), 'utf8');
  fs.writeFileSync(fallbackCompositionPath, buildComposition(projectModel, { fallback: true }), 'utf8');
  const plan = {
    buildId, deterministic: true, hyperframesVersion: HYPERFRAMES_VERSION,
    video: { ...VIDEO, durationSeconds: model.duration, frameCount: Math.round(model.duration * VIDEO.fps) },
    compositionPath, fallbackCompositionPath, outputPath: model.outputPath,
    files: inspectFiles(model), projectFiles
  };
  fs.writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  return { ...plan, planPath, workDir };
}

function resolveExecutable(name) {
  for (const base of [ROOT, path.resolve(ROOT, '..')]) {
    const packageDir = path.join(base, 'node_modules', name);
    const manifestPath = path.join(packageDir, 'package.json');
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const declared = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[name];
      if (!declared) continue;
      const script = path.resolve(packageDir, declared);
      if (!script.startsWith(`${path.resolve(packageDir)}${path.sep}`) || !fs.existsSync(script)) continue;
      return { command: process.execPath, argsPrefix: [script], script };
    } catch { /* try parent workspace */ }
  }
  return null;
}

function resolveFfmpeg() {
  if (process.env.FFMPEG_PATH) return { path: process.env.FFMPEG_PATH, source: 'FFMPEG_PATH', exists: fs.existsSync(process.env.FFMPEG_PATH) };
  try {
    const staticPath = require('ffmpeg-static');
    return { path: staticPath, source: 'ffmpeg-static', exists: fs.existsSync(staticPath) };
  } catch { return { path: null, source: null, exists: false }; }
}

function runProcess(command, args, timeoutMs, env = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = '', stderr = '', timedOut = false, settled = false;
    let child;
    try {
      child = spawn(command, args, { cwd: ROOT, env: { ...process.env, HYPERFRAMES_NO_UPDATE_CHECK: '1', ...env }, windowsHide: true, shell: false });
    } catch (error) { return resolve({ ok: false, error: error.message, exitCode: null, stdout, stderr, timedOut, elapsedMs: Date.now() - started }); }
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout?.on('data', chunk => { stdout += chunk; if (stdout.length > 64_000) stdout = stdout.slice(-64_000); });
    child.stderr?.on('data', chunk => { stderr += chunk; if (stderr.length > 64_000) stderr = stderr.slice(-64_000); });
    child.on('error', error => { if (settled) return; settled = true; clearTimeout(timer); resolve({ ok: false, error: error.message, exitCode: null, stdout, stderr, timedOut, elapsedMs: Date.now() - started }); });
    child.on('close', exitCode => { if (settled) return; settled = true; clearTimeout(timer); resolve({ ok: exitCode === 0 && !timedOut, exitCode, stdout: stdout.trim(), stderr: stderr.trim(), timedOut, elapsedMs: Date.now() - started }); });
  });
}

async function hyperframesInfo(timeoutMs) {
  const launch = resolveExecutable('hyperframes');
  if (!launch) return { available: false, expectedVersion: HYPERFRAMES_VERSION, reason: 'local hyperframes package entry point not found' };
  const result = await runProcess(launch.command, [...launch.argsPrefix, '--version'], timeoutMs);
  const detectedVersion = `${result.stdout} ${result.stderr}`.match(/\b\d+\.\d+\.\d+\b/)?.[0] || null;
  return { available: result.ok, launch, expectedVersion: HYPERFRAMES_VERSION, detectedVersion, compatible: detectedVersion === HYPERFRAMES_VERSION, probe: result };
}

module.exports = { ROOT, VIDEO, HYPERFRAMES_VERSION, DEFAULT_TIMEOUT_MS, CliError, validateInput, readInput, normalizeInput, inspectFiles, buildComposition, prepareArtifacts, resolveFfmpeg, resolveExecutable, runProcess, hyperframesInfo };
