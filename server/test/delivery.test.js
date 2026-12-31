import test from 'node:test';
import assert from 'node:assert/strict';
import { adsetDelivery, campaignDelivery } from '../src/delivery.js';

const set = (more) => ({ adsetId: '1', name: 'A', status: 'ACTIVE', learningStatus: '', learningConversions: 0, ...more });
const on = { status: 'ACTIVE' };

test('phân phối của nhóm quảng cáo', () => {
  assert.equal(adsetDelivery(set(), on).state, 'active');
  assert.equal(adsetDelivery(set({ learningStatus: 'SUCCESS' }), on).state, 'active');
  assert.deepEqual(adsetDelivery(set({ learningStatus: 'LEARNING', learningConversions: 12 }), on), { state: 'learning', adsets: [{ id: '1', name: 'A', conversions: 12 }] });
  assert.equal(adsetDelivery(set({ learningStatus: 'FAIL' }), on).state, 'limited');
  assert.equal(adsetDelivery(set({ status: 'PAUSED', learningStatus: 'LEARNING' }), on).state, 'off');
  assert.equal(adsetDelivery(set(), { status: 'PAUSED' }).state, 'off');
  assert.equal(adsetDelivery(set({ status: '' }), on), null);
});

test('phân phối của chiến dịch gộp từ các nhóm đang chạy', () => {
  const sets = [set(), set({ adsetId: '2', learningStatus: 'LEARNING', learningConversions: 3 }), set({ adsetId: '3', status: 'PAUSED', learningStatus: 'LEARNING' })];
  const got = campaignDelivery(on, sets);
  assert.equal(got.state, 'learning');
  assert.deepEqual(got.adsets.map((a) => a.id), ['2']);
  assert.equal(campaignDelivery({ status: 'PAUSED' }, sets).state, 'off');
  assert.equal(campaignDelivery(on, [set({ status: 'PAUSED' })]).state, 'off');
  assert.equal(campaignDelivery(on, []).state, 'active');
  assert.equal(campaignDelivery(undefined, []), null);
});
