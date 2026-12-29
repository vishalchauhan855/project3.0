// Custom tests for rules in docs/booking-rules.md not covered by the provided suite.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { slotAt, startServer } from './helpers/server.js';

// Thursday 17 December 2026, 10:00 IST.
const NOW = '2026-12-17T10:00:00+05:30';
let app;
beforeEach(async () => { app = await startServer(NOW); });
afterEach(async () => { await app.close(); });

const hold = (slotId, phone = '9826012345', name = 'Priya') => app.post('/api/holds', { slotId, phone, name });

test('section 4: 12-digit 91-prefixed and hyphenated phones normalise to the same 10 digits for hold limit', async () => {
  assert.equal((await hold('VN-C1-2026-12-17-18', '919826012345')).status, 201);
  assert.equal((await hold('VN-C1-2026-12-17-19', '+91-98260-12345')).status, 201);
  const third = await hold('VN-C1-2026-12-17-20', '91 98260-12345');
  assert.equal(third.status, 409);
  assert.equal(third.body.error.code, 'HOLD_LIMIT');

  const stored = app.db.prepare('SELECT DISTINCT phone FROM holds').all().map((r) => r.phone);
  assert.deepEqual(stored, ['9826012345']);
});

test('section 4: ambiguous or over-prefixed phone numbers are rejected with 400 INVALID_PHONE', async () => {
  for (const phone of ['91982601234', '009826012345', '+9109826012345', '0919826012345', '98260123456']) {
    const res = await hold('VN-C1-2026-12-17-18', phone);
    assert.equal(res.status, 400, `expected "${phone}" to be rejected`);
    assert.equal(res.body.error.code, 'INVALID_PHONE');
  }
});

test('section 3: a hold exactly 60 minutes before start succeeds, 59m59s before fails', async () => {
  app.setNow('2026-12-17T17:00:01+05:30');
  const tooLate = await hold('VN-C1-2026-12-17-18');
  assert.equal(tooLate.status, 422);
  assert.equal(tooLate.body.error.code, 'TOO_SOON');

  app.setNow('2026-12-17T17:00:00+05:30');
  const exact = await hold('VN-C1-2026-12-17-18');
  assert.equal(exact.status, 201);
});

test('section 1 & 2: Vijay Nagar has the 23:00 slot on Friday at Rs 1,000, not on Thursday', async () => {
  const fri = await app.get('/api/slots?pitch=VN-C1&date=2026-12-18');
  const late = slotAt(fri.body, '23:00');
  assert.ok(late, 'Friday should include 23:00');
  assert.equal(late.end, '24:00');
  assert.equal(late.pricePaise, 100000);

  const thu = await app.get('/api/slots?pitch=VN-C1&date=2026-12-17');
  assert.equal(slotAt(thu.body, '23:00'), undefined);
});

test('section 3: expired holds no longer count toward the 2-hold limit', async () => {
  assert.equal((await hold('VN-C1-2026-12-17-18', '9826012345')).status, 201);
  assert.equal((await hold('VN-C1-2026-12-17-19', '9826012345')).status, 201);
  assert.equal((await hold('VN-C1-2026-12-17-20', '9826012345')).status, 409);

  app.setNow('2026-12-17T10:10:00+05:30');
  const res = await hold('VN-C1-2026-12-17-20', '9826012345');
  assert.equal(res.status, 201);
});

test('section 5: confirming an expired hold still returns 410 HOLD_EXPIRED even after someone else holds the slot', async () => {
  const first = await hold('VN-C1-2026-12-17-18', '9826012345', 'Asha');
  assert.equal(first.status, 201);

  app.setNow('2026-12-17T10:10:00+05:30');
  const second = await hold('VN-C1-2026-12-17-18', '9826099999', 'Vikram');
  assert.equal(second.status, 201);

  const confirmExpired = await app.post(`/api/holds/${first.body.holdId}/confirm`);
  assert.equal(confirmExpired.status, 410);
  assert.equal(confirmExpired.body.error.code, 'HOLD_EXPIRED');
});

test('section 6: releasing a hold twice returns 204 and frees the slot for others', async () => {
  const h = await hold('VN-C1-2026-12-17-18', '9826012345');
  assert.equal((await app.del(`/api/holds/${h.body.holdId}`)).status, 204);
  assert.equal((await app.del(`/api/holds/${h.body.holdId}`)).status, 204);

  const grid = await app.get('/api/slots?pitch=VN-C1&date=2026-12-17');
  assert.equal(slotAt(grid.body, '18:00').status, 'free');
  assert.equal((await hold('VN-C1-2026-12-17-18', '9826055555', 'Riya')).status, 201);
});

test('section 2: Christmas Day adds Rs 200 surcharge to Rau football off-peak and peak slots', async () => {
  const res = await app.get('/api/slots?pitch=RAU-F1&date=2026-12-25');
  assert.equal(res.status, 200);
  assert.equal(slotAt(res.body, '10:00').pricePaise, 120000);
  assert.equal(slotAt(res.body, '16:00').pricePaise, 120000);
  assert.equal(slotAt(res.body, '17:00').pricePaise, 180000);
});

test('section 8: database constraints directly reject duplicate live holds and duplicate bookings for one slot', async () => {
  const h = await hold('VN-C1-2026-12-17-18', '9826012345');
  assert.equal(h.status, 201);

  assert.throws(
    () => app.db.prepare(
      `INSERT INTO holds (id, slot_id, pitch_id, phone, name, amount_paise, status, created_at, expires_at)
       VALUES ('dup-hold', 'VN-C1-2026-12-17-18', 'VN-C1', '9826099999', 'Dup', 140000, 'active', 0, 9999999999999)`,
    ).run(),
    /UNIQUE constraint failed/,
  );

  const c = await app.post(`/api/holds/${h.body.holdId}/confirm`);
  assert.equal(c.status, 200);

  assert.throws(
    () => app.db.prepare(
      `INSERT INTO bookings (ref, hold_id, slot_id, phone, amount_paise, created_at)
       VALUES ('KB-DUP123', ?, 'VN-C1-2026-12-17-18', '9826012345', 140000, 0)`,
    ).run(h.body.holdId),
    /UNIQUE constraint failed/,
  );
});

test('section 7: unknown hold ids return 404 NO_SUCH_HOLD and releasing an expired hold returns 204', async () => {
  const c = await app.post('/api/holds/does-not-exist/confirm');
  assert.equal(c.status, 404);
  assert.equal(c.body.error.code, 'NO_SUCH_HOLD');

  const d = await app.del('/api/holds/does-not-exist');
  assert.equal(d.status, 404);
  assert.equal(d.body.error.code, 'NO_SUCH_HOLD');

  const h = await hold('VN-C1-2026-12-17-18', '9826012345');
  app.setNow('2026-12-17T10:15:00+05:30');
  assert.equal((await app.del(`/api/holds/${h.body.holdId}`)).status, 204);
});
