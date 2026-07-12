#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  ROOT, VIDEO, HYPERFRAMES_VERSION, DEFAULT_TIMEOUT_MS, CliError, readInput, normalizeInput,
  inspectFiles, prepareArtifacts, resolveFfmpeg, resolveExecutable, runProcess, hyperframesInfo
} = require('./lib');

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = { timeoutMs: DEFAULT_TIMEOUT_MS };
  const positionals = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--timeout') {
      const value = Number(rest[++i]);
      if (!Number.isFinite(value) || value < 1000 || value > 900_000) throw new CliError('BAD_ARGUMENT', '--timeout must be 1000-900000 milliseconds');
      options.timeoutMs = value;
    } else if (rest[i] === '--strict') options.strict = true;
    else throwIfFlag(rest[i], positionals);
  }
  return { command, options, positionals };
}

function throwIfFlag(value, positionals) {
  if (value.startsWith('-')) throw new CliError('BAD_ARGUMENT', `Unknown option: ${value}`);
  positionals.push(value);
}

function output(result, exitCode = 0) {
  process.stdout.write(`${JSON.stringify({ schemaVersion: 1, ...result })}\n`);
  process.exitCode = exitCode;
}

function loadModel(inputPath) {
  if (!inputPath) throw new CliError('BAD_ARGUMENT', 'An input JSON path is required');
  const input = readInput(inputPath);
  return { ...input, model: normalizeInput(input.data, input.baseDir) };
}

async function validateCommand(inputPath) {
  const { model, inputPath: absolute } = loadModel(inputPath);
  const files = inspectFiles(model);
  const missingFiles = files.filter(file => !file.exists);
  output({ ok: missingFiles.length === 0, command: 'validate', inputPath: absolute, dimensions: VIDEO, durationSeconds: model.duration, outputPath: model.outputPath, files, warnings: missingFiles.map(file => `${file.field} does not exist: ${file.path}`) }, missingFiles.length ? 2 : 0);
}

async function doctorCommand(timeoutMs, warmup) {
  const [hyperframes, nodeProbe] = await Promise.all([
    hyperframesInfo(Math.min(timeoutMs, 15_000)),
    Promise.resolve({ version: process.version, compatible: Number(process.versions.node.split('.')[0]) >= 18 })
  ]);
  const ffmpeg = resolveFfmpeg();
  let ffmpegProbe = null;
  if (ffmpeg.path) ffmpegProbe = await runProcess(ffmpeg.path, ['-version'], Math.min(timeoutMs, 15_000));
  let hyperframesDoctor = null;
  if (warmup && hyperframes.available) hyperframesDoctor = await runProcess(hyperframes.launch.command, [...hyperframes.launch.argsPrefix, 'doctor', '--json'], timeoutMs, ffmpeg.path ? { FFMPEG_PATH: ffmpeg.path } : {});
  const ok = nodeProbe.compatible && hyperframes.available && hyperframes.compatible && Boolean(ffmpegProbe?.ok) && (!warmup || hyperframesDoctor?.ok);
  output({ ok, command: warmup ? 'warmup' : 'doctor', node: nodeProbe, hyperframes, ffmpeg: { ...ffmpeg, probe: ffmpegProbe }, warmup: hyperframesDoctor, notes: [
    'Dependencies are probed only from local node_modules or FFMPEG_PATH; nothing is downloaded.',
    'validate, dry-run, and tests do not require rendering dependencies.'
  ] }, ok ? 0 : 3);
}

async function dryRunCommand(inputPath) {
  const { model, inputPath: absolute } = loadModel(inputPath);
  const artifacts = prepareArtifacts(model);
  const missingFiles = artifacts.files.filter(file => !file.exists);
  output({ ok: true, command: 'dry-run', inputPath: absolute, renderable: missingFiles.length === 0, artifacts, warnings: missingFiles.map(file => `${file.field} does not exist; fallback composition remains available`) });
}

async function fallbackRender(model, artifacts, timeoutMs, reason) {
  const ffmpeg = resolveFfmpeg();
  const fallbackPath = path.join(artifacts.workDir, 'fallback.mp4');
  if (!ffmpeg.path || !ffmpeg.exists) return { ok: false, mode: 'artifact-only', reason, compositionPath: artifacts.fallbackCompositionPath, planPath: artifacts.planPath };
  fs.mkdirSync(path.dirname(fallbackPath), { recursive: true });
  const args = ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=0x0b1020:s=${VIDEO.width}x${VIDEO.height}:r=${VIDEO.fps}:d=${model.duration}`];
  if (model.audioPath && fs.existsSync(model.audioPath)) args.push('-i', model.audioPath, '-map', '0:v:0', '-map', '1:a:0', '-af', 'apad', '-c:a', 'aac', '-b:a', '192k');
  args.push('-t', String(model.duration), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-threads', '1', '-y', fallbackPath);
  const result = await runProcess(ffmpeg.path, args, timeoutMs);
  return { ok: result.ok && fs.existsSync(fallbackPath), mode: result.ok ? 'fallback-video' : 'artifact-only', reason, outputPath: result.ok ? fallbackPath : undefined, compositionPath: artifacts.fallbackCompositionPath, planPath: artifacts.planPath, ffmpeg: { source: ffmpeg.source, result } };
}

async function muxNarration(model, ffmpeg, timeoutMs) {
  if (!model.audioPath) return { ok: true, muxed: false };
  if (!ffmpeg.path || !ffmpeg.exists) return { ok: false, muxed: false, reason: 'FFmpeg is unavailable' };
  const muxedPath = model.outputPath.replace(/\.mp4$/i, '.muxed.mp4');
  const args = [
    '-hide_banner', '-loglevel', 'error',
    '-i', model.outputPath,
    '-i', model.audioPath,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
    '-af', 'apad', '-t', String(model.duration),
    '-movflags', '+faststart', '-y', muxedPath
  ];
  const result = await runProcess(ffmpeg.path, args, timeoutMs);
  if (!result.ok || !fs.existsSync(muxedPath)) {
    try { fs.rmSync(muxedPath, { force: true }); } catch { /* best effort */ }
    return { ok: false, muxed: false, reason: 'FFmpeg narration mux failed', result };
  }
  fs.copyFileSync(muxedPath, model.outputPath);
  fs.rmSync(muxedPath, { force: true });
  return { ok: true, muxed: true, codec: 'aac', result };
}

async function renderCommand(inputPath, options) {
  const { model, inputPath: absolute } = loadModel(inputPath);
  const artifacts = prepareArtifacts(model);
  const missing = artifacts.files.filter(file => !file.exists);
  if (missing.length) {
    const fallback = await fallbackRender(model, artifacts, options.timeoutMs, 'One or more input media files are missing');
    output({ ok: false, command: 'render', inputPath: absolute, degraded: true, missingFiles: missing, artifacts, fallback }, options.strict ? 4 : 0);
    return;
  }
  const launch = resolveExecutable('hyperframes');
  const info = await hyperframesInfo(Math.min(options.timeoutMs, 15_000));
  if (!launch || !info.available || !info.compatible) {
    const fallback = await fallbackRender(model, artifacts, options.timeoutMs, !launch ? 'HyperFrames is not installed locally' : `HyperFrames ${HYPERFRAMES_VERSION} is required`);
    output({ ok: false, command: 'render', inputPath: absolute, degraded: true, hyperframes: info, artifacts, fallback }, options.strict ? 4 : 0);
    return;
  }
  fs.mkdirSync(path.dirname(model.outputPath), { recursive: true });
  const ffmpeg = resolveFfmpeg();
  const env = ffmpeg.path ? { FFMPEG_PATH: ffmpeg.path } : {};
  const render = await runProcess(launch.command, [...launch.argsPrefix, 'render', artifacts.workDir, '-o', model.outputPath], options.timeoutMs, env);
  if (render.ok && fs.existsSync(model.outputPath)) {
    const audioMux = await muxNarration(model, ffmpeg, options.timeoutMs);
    if (audioMux.ok) {
      output({ ok: true, command: 'render', inputPath: absolute, degraded: false, outputPath: model.outputPath, bytes: fs.statSync(model.outputPath).size, artifacts, renderer: { name: 'hyperframes', version: HYPERFRAMES_VERSION, elapsedMs: render.elapsedMs, audioMux } });
      return;
    }
    const fallback = await fallbackRender(model, artifacts, options.timeoutMs, audioMux.reason);
    output({ ok: false, command: 'render', inputPath: absolute, degraded: true, artifacts, render, audioMux, fallback }, options.strict ? 5 : 0);
    return;
  }
  const fallback = await fallbackRender(model, artifacts, options.timeoutMs, render.timedOut ? 'HyperFrames render timed out' : 'HyperFrames render failed');
  output({ ok: false, command: 'render', inputPath: absolute, degraded: true, artifacts, render, fallback }, options.strict ? 5 : 0);
}

function usage() {
  return { usage: ['node src/cli.js validate <input.json>', 'node src/cli.js doctor [--timeout <ms>]', 'node src/cli.js warmup [--timeout <ms>]', 'node src/cli.js dry-run <input.json>', 'node src/cli.js render <input.json> [--timeout <ms>] [--strict]'] };
}

async function main() {
  const { command, options, positionals } = parseArgs(process.argv.slice(2));
  if (!command || ['help', '--help', '-h'].includes(command)) return output({ ok: true, command: 'help', ...usage() });
  if (command === 'validate') return validateCommand(positionals[0]);
  if (command === 'doctor') return doctorCommand(options.timeoutMs, false);
  if (command === 'warmup') return doctorCommand(options.timeoutMs, true);
  if (command === 'dry-run') return dryRunCommand(positionals[0]);
  if (command === 'render') return renderCommand(positionals[0], options);
  throw new CliError('BAD_ARGUMENT', `Unknown command: ${command}`, usage());
}

main().catch(error => output({ ok: false, command: process.argv[2] || null, error: { code: error.code || 'UNEXPECTED_ERROR', message: error.message, details: error.details } }, error.code === 'VALIDATION_FAILED' ? 2 : 1));
