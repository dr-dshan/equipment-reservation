import test from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTION_ORIGIN, resetRedirect, secondsRemaining, retryAfterSeconds, readRecoveryLink, passwordValidation, isUnknownEmail } from '../lib/passwordRecovery.ts';
const base = PRODUCTION_ORIGIN + '/reset-password';
test('canonical redirect cannot fall back to localhost on production', () => {
  assert.equal(resetRedirect('http://localhost:3000', PRODUCTION_ORIGIN), base);
  assert.equal(resetRedirect(undefined, 'https://preview.vercel.app'), base);
  assert.equal(resetRedirect('https://equipment.example.org/path', 'https://preview.vercel.app'), 'https://equipment.example.org/reset-password');
  assert.equal(resetRedirect(undefined, 'http://localhost:3000'), 'http://localhost:3000/reset-password');
});
test('countdown and rate limit', () => {
  assert.equal(secondsRemaining(61000, 1000), 60);
  assert.equal(secondsRemaining(61000, 27001), 34);
  assert.equal(secondsRemaining(61000, 61001), 0);
  assert.equal(retryAfterSeconds({message:'For security purposes, you can only request this after 34 seconds.'}), 34);
  assert.equal(retryAfterSeconds({status:429}), 60);
  assert.equal(retryAfterSeconds({status:500}), null);
  assert.equal(isUnknownEmail({code:'user_not_found'}), true);
});
test('recovery links accept explicit OTP or legacy tokens only', () => {
  for (const sep of ['#','?']) assert.deepEqual(readRecoveryLink(base+sep+'token_hash=secret&type=recovery'), {kind:'hash',tokenHash:'secret'});
  assert.deepEqual(readRecoveryLink(base+'#access_token=a&refresh_token=b&type=recovery'), {kind:'session',accessToken:'a',refreshToken:'b'});
  assert.deepEqual(readRecoveryLink(base+'#error=access_denied&error_code=otp_expired'), {kind:'invalid',reason:'expired'});
  assert.deepEqual(readRecoveryLink(base), {kind:'invalid',reason:'missing'});
  assert.equal(readRecoveryLink(base+'#type=signup&token_hash=secret').kind, 'invalid');
  assert.equal(readRecoveryLink(base+'#type=recovery&access_token=a').kind, 'invalid');
  assert.equal(readRecoveryLink(base+'?code=abc').kind, 'invalid');
});
test('password length and confirmation', () => {
  assert.ok(passwordValidation('abc','abc'));
  assert.ok(passwordValidation('12345678','87654321'));
  assert.equal(passwordValidation('long-password','long-password'), null);
});
