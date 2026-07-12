'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { ROOT, HYPERFRAMES_VERSION, validateInput, normalizeInput, buildComposition, prepareArtifacts } = require('../src/lib');

const valid = {
  story: {
    title: 'A deterministic update',
    hook: 'One clear sentence.',
    narration: 'A short narration for the reel.',
    captions: ['First caption', 'Second caption']
  },
  assets: [{ path: 'examples/assets/progress.svg', type: 'image', fit: 'cover' }],
  audioPath: null,
  outputPath: 'out/test.mp4',
  durationSeconds: 10
};

test('accepts the documented structured input', () => {
  assert.deepEqual(validateInput(valid), []);
});

test('rejects reels longer than 20 seconds and invalid caption timing', () => {
  const bad = structuredClone(valid);
  bad.durationSeconds = 21;
  bad.story.captions = [{ text: 'bad timing', start: 4, end: 3 }];
  const fields = validateInput(bad).map(error => error.field);
  assert.ok(fields.includes('durationSeconds'));
  assert.ok(fields.includes('story.captions[0].end'));
});

test('normalizes untimed captions deterministically', () => {
  const one = normalizeInput(valid, ROOT);
  const two = normalizeInput(valid, ROOT);
  assert.deepEqual(one.story.captions, two.story.captions);
  assert.equal(one.width, 1080);
  assert.equal(one.height, 1920);
  assert.equal(one.fps, 30);
});

test('builds a self-contained HyperFrames 0.7.54-compatible composition', () => {
  const model = normalizeInput(valid, ROOT);
  const html = buildComposition(model);
  assert.match(html, /data-composition-id="relaycrew-reel"/);
  assert.match(html, /data-width="1080"/);
  assert.match(html, /data-height="1920"/);
  assert.match(html, /data-duration="10"/);
  assert.match(html, /class="brand-mark"/);
  assert.match(html, /One assistant\. A constellation of agents\./);
  assert.match(html, /#0B132B/);
  assert.match(html, /#2563FF/);
  assert.doesNotMatch(html, /https?:\/\//);
});

test('dry-run artifacts do not require HyperFrames or FFmpeg', () => {
  const model = normalizeInput(valid, ROOT);
  const artifacts = prepareArtifacts(model);
  assert.equal(artifacts.hyperframesVersion, HYPERFRAMES_VERSION);
  assert.ok(fs.existsSync(artifacts.compositionPath));
  assert.ok(fs.existsSync(artifacts.fallbackCompositionPath));
  assert.ok(fs.existsSync(artifacts.planPath));
  assert.ok(path.resolve(artifacts.workDir).startsWith(path.resolve(ROOT)));
  assert.equal(artifacts.projectFiles.length, 1);
  assert.ok(fs.existsSync(artifacts.projectFiles[0].targetPath));
  const html = fs.readFileSync(artifacts.compositionPath, 'utf8');
  assert.match(html, /src="assets\/asset-01\.svg"/);
  assert.doesNotMatch(html, /src="file:\/\//);
});
