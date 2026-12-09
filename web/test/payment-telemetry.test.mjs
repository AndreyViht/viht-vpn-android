import test from 'node:test';
import assert from 'node:assert/strict';
import {reportAndroidPayment} from '../src/services/paymentTelemetry.js';

test('payment funnel events share a checkout attempt and expose only allowed metadata', () => {
  const events=[];
  globalThis.window={electronAPI: {reportPaymentTelemetry(value) { events.push(value); return Promise.resolve({ok:true}); }}};
  const attempt = 'ac02c698-e7fc-48b7-bef1-03037df1f6c2';
  reportAndroidPayment(attempt,'opened',{kind:'subscription'});
  reportAndroidPayment(attempt,'tariff_selected',{kind:'subscription',price:200,days:30,email:'private@test.invalid'});
  reportAndroidPayment(attempt,'pay_pressed',{kind:'subscription',token:'not-sent'});
  assert.equal(events.length,3);
  assert.deepEqual(events.map(x=>x.event),['opened','tariff_selected','pay_pressed']);
  assert.ok(events.every(x=>x.attempt_id===attempt && x.channel==='android'));
  assert.equal(new Set(events.map(x=>x.event_id)).size,3);
  assert.deepEqual(Object.keys(events[1]).sort(),['attempt_id','channel','days','event','event_id','kind','price']);
  assert.equal(events[1].price,200);
});

test('native bridge failures and missing bridge cannot break payment', async () => {
  const attempt = 'ac02c698-e7fc-48b7-bef1-03037df1f6c2';
  globalThis.window={electronAPI: {reportPaymentTelemetry() { throw Error('mock bridge failure'); }}};
  assert.doesNotThrow(()=>reportAndroidPayment(attempt,'closed'));
  globalThis.window={electronAPI: {reportPaymentTelemetry() { return Promise.reject(Error('mock timeout')); }}};
  assert.doesNotThrow(()=>reportAndroidPayment(attempt,'returned'));
  await new Promise(resolve=>setImmediate(resolve));
  globalThis.window={};
  assert.doesNotThrow(()=>reportAndroidPayment(attempt,'checkout_failed'));
});
