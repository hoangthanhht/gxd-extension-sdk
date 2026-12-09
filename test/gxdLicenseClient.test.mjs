// node --test gxd-sdk/license-client/test   (after building dist/ with build.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { generateKeyPairSync, sign } from 'node:crypto';

const require = createRequire(import.meta.url);
// dist is built with vscode as an external; the pure functions never touch it.
const Module = require('node:module');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
	return request === 'vscode' ? require.resolve('./vscode-stub.cjs') : origResolve.call(this, request, ...rest);
};
const lib = require('../dist/gxdLicenseClient.js');

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const rawPub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
const keys = [{ kid: 'k1', key: rawPub }];
const now = 1_800_000_000;
const machine = lib.hashGxdMachine('{AAAA-bbbb}'.replace(/[{}]/g, ''));
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(payload, header = { alg: 'EdDSA', typ: 'GXD-LICENSE', kid: 'k1' }, key = privateKey) {
	const h = b64(header), p = b64(payload);
	return `${h}.${p}.${sign(null, Buffer.from(`${h}.${p}`), key).toString('base64url')}`;
}
const good = { machine, extensions: ['gxd-local.gxd-pdf-preflight'], product: 'EXTX', exp: now + 1000, license_exp: now + 99999 };
const verify = (t, extra = {}) => lib.verifyGxdExtensionToken({ token: t, extensionId: 'gxd-local.gxd-pdf-preflight', machine, nowMs: now * 1000, keys, ...extra });

test('valid token passes and returns license_exp', () => {
	assert.deepEqual(verify(token(good)), { ok: true, licenseExp: now + 99999 });
});
test('extension id match is case-insensitive', () => {
	assert.equal(verify(token({ ...good, extensions: ['GXD-Local.GXD-PDF-Preflight'] })).ok, true);
});
test('signature by another key is invalid', () => {
	assert.deepEqual(verify(token(good, undefined, generateKeyPairSync('ed25519').privateKey)), { ok: false, reason: 'invalid' });
});
test('tampered payload is invalid', () => {
	const [h, , s] = token(good).split('.');
	assert.deepEqual(verify(`${h}.${b64({ ...good, machine: 'X' })}.${s}`), { ok: false, reason: 'invalid' });
});
test('token of another machine is rejected', () => {
	assert.deepEqual(verify(token({ ...good, machine: lib.hashGxdMachine('other-guid') })), { ok: false, reason: 'otherMachine' });
});
test('token of another extension (or the app token) is rejected', () => {
	assert.deepEqual(verify(token({ ...good, extensions: [] , product: 'gxdone' })), { ok: false, reason: 'otherExtension' });
});
test('past exp is expired', () => {
	assert.deepEqual(verify(token({ ...good, exp: now - 1 })), { ok: false, reason: 'expired' });
});
test('wrong header / garbage / no keys are invalid', () => {
	assert.equal(verify(token(good, { alg: 'HS256', typ: 'GXD-LICENSE', kid: 'k1' })).ok, false);
	assert.equal(verify('a.b.c').ok, false);
	assert.equal(verify('').ok, false);
	assert.equal(verify(token(good), { keys: [] }).ok, false);
});
test('machine hash matches GXD One (sha256 of "gxd-one|" + lower-case guid, 32 upper hex)', () => {
	const { createHash } = require('node:crypto');
	const guid = 'A1B2C3D4-0000-1111-2222-333344445555';
	assert.equal(lib.hashGxdMachine(` ${guid} `), createHash('sha256').update('gxd-one|' + guid.toLowerCase()).digest('hex').slice(0, 32).toUpperCase());
});
test('parses reg query output', () => {
	const out = '\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\r\n    MachineGuid    REG_SZ    1d2c3b4a-aaaa-bbbb-cccc-0123456789ab\r\n\r\n';
	assert.equal(lib.parseMachineGuid(out), '1d2c3b4a-aaaa-bbbb-cccc-0123456789ab');
	assert.equal(lib.parseMachineGuid('ERROR: not found'), undefined);
});
test('embedded production key is a valid 32-byte Ed25519 key', () => {
	for (const k of lib.GXD_LICENSE_PUBLIC_KEYS) {
		assert.equal(Buffer.from(k.key, 'base64').length, 32);
	}
});
