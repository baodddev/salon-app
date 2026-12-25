import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Role } from './enums';
import { PHONE_RE } from './validation';

const repoRoot = resolve(__dirname, '../../../../');

describe('BE ↔ FE Contract Parity', () => {
  it('keeps Role union in packages/shared/src/auth.tsx identical to backend Role enum', () => {
    const authSrc = readFileSync(resolve(repoRoot, 'packages/shared/src/auth.tsx'), 'utf8');
    const match = authSrc.match(/export type Role\s*=\s*([^;]+);/);
    expect(match).not.toBeNull();
    const feRoles = [...match![1].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]).sort();
    const beRoles = Object.values(Role).sort();
    expect(feRoles).toEqual(beRoles);
  });

  it('keeps PHONE_RE in packages/shared/src/validation.ts identical to backend PHONE_RE', () => {
    const valSrc = readFileSync(resolve(repoRoot, 'packages/shared/src/validation.ts'), 'utf8');
    const match = valSrc.match(/export const PHONE_RE\s*=\s*\/([^/]+)\/;/);
    expect(match).not.toBeNull();
    expect(match![1]).toBe(PHONE_RE.source);
  });

  it('keeps ROLE_LABEL in web-staff covering every backend Role', () => {
    const labelsSrc = readFileSync(resolve(repoRoot, 'apps/web-staff/src/lib/labels.ts'), 'utf8');
    const block = labelsSrc.match(/export const ROLE_LABEL[^=]*=\s*\{([\s\S]*?)\};/);
    expect(block).not.toBeNull();
    for (const role of Object.values(Role)) {
      expect(block![1]).toContain(`${role}:`);
    }
  });
});
