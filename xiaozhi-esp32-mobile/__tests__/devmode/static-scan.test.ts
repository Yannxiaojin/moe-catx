/**
 * devmode static scan (owner 20261102_moecat-devmode, tasks T12).
 * AC-7: zero literal colors and zero Chinese copy literals in the screen source;
 * all copy goes through t() text keys and all visuals through theme tokens.
 */
import fs from 'fs';
import path from 'path';

const SCREEN = path.join(__dirname, '../../src/moecat/devmode/DevModeScreen.tsx');

describe('20261102_moecat-devmode static scan (T12 / AC-7)', () => {
  test('AC-7 zero color literals and zero Chinese copy literals', () => {
    const source = fs.readFileSync(SCREEN, 'utf8');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    expect(code).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(code).not.toMatch(/[\u4e00-\u9fff]/);
    expect(code).toMatch(/useText\(\)/);
    expect(code).toMatch(/tokens\./);
  });
});
