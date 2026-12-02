import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { configureTestDatabase } from './database-fixture.ts';
import { DEFAULT_AVATAR, AVATAR_PHOTO_LIMIT } from '../src/lib/account-avatar.ts';
await configureTestDatabase('account-avatar');
const { mutate, snapshot } = await import('../src/lib/service.ts');
const { run, one, hashPassword } = await import('../src/lib/db.ts');
const users: any[] = [];
for (const [role, name] of [
  ['admin', 'ADMIN'],
  ['concierge', 'CONCIERGE'],
  ['it', 'IT'],
  ['monitor', 'BAR'],
  ['admin', 'MARKETING'],
]) {
  const user = { id: randomUUID(), role, name, employee_id: null, must_change: 0 };
  await run(
    'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
    user.id,
    user.id + '@avatar.test',
    hashPassword('Test only'),
    role,
    null,
    name,
  );
  users.push(user);
}

test('every account role can save its own icon; snapshots persist and isolate choices', async () => {
  for (const [i, user] of users.entries()) {
    assert.deepEqual((await snapshot(user)).user.avatar, DEFAULT_AVATAR);
    const avatar = {
      kind: 'icon',
      icon: i % 2 ? 'shield' : 'crown',
      color: i % 2 ? 'blue' : 'green',
    };
    await mutate(user, 'account.avatar.save', { avatar });
    assert.deepEqual((await snapshot(user)).user.avatar, avatar);
    const audit = await one(
      "SELECT * FROM audit_logs WHERE user_id=? AND action='account.icon_updated'",
      user.id,
    );
    assert.equal(audit.target_id, user.id);
  }
  for (const user of users) {
    const before = (await snapshot(users[0])).user.avatar;
    await assert.rejects(
      mutate(user, 'account.avatar.save', { id: users[0].id, avatar: DEFAULT_AVATAR }),
      /only change your own/,
    );
    assert.deepEqual((await snapshot(users[0])).user.avatar, before);
  }
  await mutate(users[1], 'account.avatar.save', { avatar: DEFAULT_AVATAR });
  assert.deepEqual((await snapshot(users[1])).user.avatar, DEFAULT_AVATAR);
  assert.equal((await snapshot(users[0])).user.avatar.icon, 'crown');
});

test('pictures are decoded, resized, stripped of metadata and excluded from audit payloads', async () => {
  const jpeg = await sharp({
    create: { width: 160, height: 120, channels: 3, background: '#dac080' },
  })
    .jpeg()
    .withMetadata()
    .toBuffer();
  const photo = 'data:image/jpeg;base64,' + jpeg.toString('base64');
  await mutate(users[3], 'account.avatar.save', { avatar: { kind: 'photo', photo } });
  const stored = (await snapshot(users[3])).user.avatar;
  assert.equal(stored.kind, 'photo');
  assert(stored.photo.length <= AVATAR_PHOTO_LIMIT);
  const info = await sharp(Buffer.from(stored.photo.split(',')[1], 'base64')).metadata();
  assert.equal(info.width, 96);
  assert.equal(info.height, 96);
  assert.equal(info.format, 'jpeg');
  assert.equal(info.exif, undefined);
  const audit = await one(
    "SELECT * FROM audit_logs WHERE user_id=? AND action='account.icon_updated' ORDER BY created_at DESC LIMIT 1",
    users[3].id,
  );
  assert.deepEqual(JSON.parse(audit.after_value), { kind: 'photo' });
  const other = await snapshot(users[2]);
  assert(!JSON.stringify(other).includes(stored.photo));
});

test('invalid icons, remote URLs, SVG, corrupt or oversized pictures never change the saved icon', async () => {
  const user = users[4],
    before = (await snapshot(user)).user.avatar;
  const big = await sharp({
    create: { width: 600, height: 600, channels: 3, background: '#000000' },
  })
    .jpeg()
    .toBuffer();
  for (const avatar of [
    null,
    { kind: 'icon', icon: '<script>', color: 'gold' },
    { kind: 'initials', color: 'red;display:none' },
    { kind: 'photo', photo: 'https://example.com/photo.jpg' },
    { kind: 'photo', photo: 'data:image/svg+xml;base64,PHN2Zz4=' },
    { kind: 'photo', photo: 'data:image/jpeg;base64,YmFk' },
    { kind: 'photo', photo: 'data:image/jpeg;base64,' + 'A'.repeat(16000) },
    { kind: 'photo', photo: 'data:image/jpeg;base64,' + big.toString('base64') },
  ]) {
    await assert.rejects(mutate(user, 'account.avatar.save', { avatar }));
    assert.deepEqual((await snapshot(user)).user.avatar, before);
  }
  await assert.rejects(
    mutate({ ...user, role: 'employee' }, 'account.avatar.save', { avatar: DEFAULT_AVATAR }),
    (e: any) => e.status === 403,
  );
});

test('icon saving rolls back if its audit entry fails', async () => {
  const id = randomUUID();
  await assert.rejects(
    mutate({ ...users[0], id }, 'account.avatar.save', { avatar: DEFAULT_AVATAR }),
  );
  assert.equal(
    await one('SELECT value FROM system_settings WHERE key=?', 'account_avatar.' + id),
    undefined,
  );
});
