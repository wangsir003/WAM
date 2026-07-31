import assert from 'node:assert/strict';
import test from 'node:test';

import { ClassSearchEngine, MatchType } from './classSearchEngine.ts';

function createEngine(names) {
  const engine = new ClassSearchEngine();
  engine.buildIndex(names.map(simpleName => ({
    fullName: `com.example.${simpleName}`,
    simpleName,
    packageName: 'com.example',
    filePath: `${simpleName}.kt`,
    projectPath: 'project'
  })));
  return engine;
}

test('uppercase RA only matches anchored camel humps', () => {
  const engine = createEngine([
    'RobotActivity',
    'RobotCommandActivity',
    'RobotListAdapter',
    'RobotLogActivity',
    'RobotSettingsActivity',
    'RadioController',
    'WebRtcAudioPusher',
    'LegacyFlvExtractor',
    'VoiceBroadcastSettingsPopup',
    'DemoFragment',
    'CalendarAdapter',
    'PanelOverlayUi',
    'TaskAssignOperations'
  ]);

  const results = engine.search('RA');
  assert.deepEqual(results.map(result => result.simpleName), [
    'RobotActivity',
    'RobotListAdapter',
    'RobotLogActivity',
    'RobotCommandActivity',
    'RobotSettingsActivity'
  ]);
  assert.ok(results.every(result => result.matchType === MatchType.CAMEL_HUMPS));
});

test('uppercase abbreviations can skip intermediate humps', () => {
  const engine = createEngine(['RobotCommandActivity', 'RobotCommandService']);

  assert.deepEqual(
    engine.search('RA').map(result => result.simpleName),
    ['RobotCommandActivity']
  );
  assert.deepEqual(
    engine.search('RCA').map(result => result.simpleName),
    ['RobotCommandActivity']
  );
});

test('uppercase abbreviations support acronym runs', () => {
  const engine = createEngine(['HTTPClient', 'XMLParser', 'HtmlTransformer']);

  assert.deepEqual(engine.search('HTTP').map(result => result.simpleName), ['HTTPClient']);
  assert.deepEqual(engine.search('XML').map(result => result.simpleName), ['XMLParser']);
});

test('mixed-case camel queries do not fall back to lowercase text matches', () => {
  const engine = createEngine([
    'RobotActivity',
    'RobotCommandActivity',
    'RobotLogActivity',
    'RobotSettingsActivity',
    'LegacyFlvExtractor'
  ]);

  const results = engine.search('RAct').map(result => result.simpleName);
  assert.deepEqual(results, [
    'RobotActivity',
    'RobotLogActivity',
    'RobotCommandActivity',
    'RobotSettingsActivity'
  ]);
  assert.ok(!results.includes('LegacyFlvExtractor'));
});

test('lowercase queries retain broad text search', () => {
  const engine = createEngine(['RadioController', 'DemoFragment', 'RobotActivity']);

  assert.deepEqual(engine.search('ra').map(result => result.simpleName), [
    'RadioController',
    'DemoFragment'
  ]);
  assert.deepEqual(engine.search('activity').map(result => result.simpleName), [
    'RobotActivity'
  ]);
});

test('search trims input and respects the result limit', () => {
  const engine = createEngine(['RobotActivity', 'RobotCommandActivity']);

  assert.deepEqual(engine.search('  RA  ', 'project', 1).map(result => result.simpleName), [
    'RobotActivity'
  ]);
  assert.deepEqual(engine.search('RA', 'project', 0), []);
});
