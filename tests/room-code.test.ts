import { describe, it } from 'node:test';
import * as assert from 'node:assert';
import { generateRoomCode, isValidRoomCode } from '../shared/dist/index.js';

describe('5-Character Room Code Generator', () => {
  it('should generate valid 5-character codes without ambiguous characters', () => {
    const codes = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const code = generateRoomCode();
      assert.strictEqual(code.length, 5);
      assert.strictEqual(isValidRoomCode(code), true);

      // Verify absence of easily confused characters (0, O, 1, I, L)
      assert.ok(!code.includes('0'));
      assert.ok(!code.includes('O'));
      assert.ok(!code.includes('1'));
      assert.ok(!code.includes('I'));
      assert.ok(!code.includes('L'));

      codes.add(code);
    }

    // High entropy check: 1000 generated codes should have near-zero collisions
    assert.ok(codes.size >= 995);
  });

  it('should validate correctly formatted codes and reject invalid ones', () => {
    assert.strictEqual(isValidRoomCode('K7M9P'), true);
    assert.strictEqual(isValidRoomCode('8X4K2'), true);
    assert.strictEqual(isValidRoomCode('k7m9p'), true); // handles lower case after normalization
    assert.strictEqual(isValidRoomCode('12345'), false); // contains '1'
    assert.strictEqual(isValidRoomCode('ABC'), false); // too short
    assert.strictEqual(isValidRoomCode('ABCDEFG'), false); // too long
    assert.strictEqual(isValidRoomCode(''), false);
  });
});
