import test from 'node:test'
import assert from 'node:assert/strict'
import { stop, schedule } from '../language.js'

test('clear requests to stop contact are recognized across supported languages', () => {
  for (const text of [
    'Do not text me again',
    "Don't call me anymore",
    'अब मैसेज मत भेजो',
    'இனி செய்தி அனுப்ப வேண்டாம்',
    'STOP messaging me',
  ]) assert.equal(stop(text), true, text)
})

test('negative and ambiguous delivery windows stay conflicted', () => {
  const now = Date.parse('2026-12-22T07:00:00Z')
  for (const text of [
    'not tomorrow morning',
    'tomorrow morning or afternoon',
    'कल सुबह नहीं',
    'நாளை காலை வேண்டாம்',
  ]) assert.equal(schedule(text.toLowerCase(), now).conflict, true, text)
})
