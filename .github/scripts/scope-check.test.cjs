// Chạy: node .github/scripts/scope-check.test.cjs
const assert = require('node:assert');
const { check } = require('./scope-check.cjs');
const team = require('../team.json');
team.members[1].github = 'tv2user';
team.members[2].github = 'tv3user';
team.members[3].github = 'tv4user';

const issue = (label, extra = {}) => ({ state: 'open', labels: [label], assignees: [], ...extra });
const file = (filename, deletions = 0, status = 'modified') => ({ filename, deletions, status });
const pr = (author, branch = 'feat/8-dieu-chinh') => ({ author, branch });

// Đúng việc, đúng phạm vi
assert.deepStrictEqual(check(team, pr('tv2user'), issue('tv2-hoadon'), [file('apps/api/src/billing/billing.service.ts', 5)], []), []);
// File cụ thể của TV2 nằm trong thư mục web-staff của TV3
assert.deepStrictEqual(check(team, pr('tv2user'), issue('tv2-hoadon'), [file('apps/web-staff/src/pages/reception/InvoiceDetail.tsx', 3)], []), []);
// Nhận issue của người khác
assert.match(check(team, pr('tv3user'), issue('tv2-hoadon'), [], [])[0], /việc của TV2/);
// Issue giao cho người khác
assert.match(check(team, pr('tv2user'), issue('tv2-hoadon', { assignees: ['someone'] }), [], [])[0], /được giao cho @someone/);
// Sửa phạm vi người khác: bị chặn, owner approve thì qua
const f = [file('apps/api/src/billing/billing.entities.ts', 0)];
assert.match(check(team, pr('tv4user', 'feat/22-chi-nhanh'), issue('tv4-backend'), f, [])[0], /phạm vi TV2/);
assert.deepStrictEqual(check(team, pr('tv4user', 'feat/22-chi-nhanh'), issue('tv4-backend'), f, ['TV2USER']), []);
// File dùng chung: thêm thì được, xóa dòng thì cần nhóm trưởng
assert.deepStrictEqual(check(team, pr('tv3user', 'feat/14-hang-cho'), issue('tv3-letan'), [file('apps/web-staff/src/App.tsx', 0)], []), []);
assert.match(check(team, pr('tv3user', 'feat/14-hang-cho'), issue('tv3-letan'), [file('apps/web-staff/src/App.tsx', 2)], [])[0], /dùng chung/);
// Sửa .github hoặc file không ai nhận → thuộc nhóm trưởng
assert.match(check(team, pr('tv3user', 'feat/14-hang-cho'), issue('tv3-letan'), [file('.github/workflows/ci.yml', 1)], [])[0], /phạm vi TV1/);
// package-lock ai cũng sửa được
assert.deepStrictEqual(check(team, pr('tv3user', 'feat/14-hang-cho'), issue('tv3-letan'), [file('apps/api/package-lock.json', 900)], []), []);
// Đổi tên file từ phạm vi người khác sang phạm vi mình
assert.match(check(team, pr('tv3user', 'feat/14-hang-cho'), issue('tv3-letan'), [{ filename: 'apps/web-staff/src/x.tsx', previous_filename: 'apps/web-customer/src/x.tsx', status: 'renamed', deletions: 0 }], [])[0], /phạm vi TV5/);
// Nhánh sai tên, tài khoản lạ, nhóm trưởng
assert.match(check(team, pr('tv2user', 'my-branch'), null, [], [])[0], /Tên nhánh/);
assert.match(check(team, pr('stranger'), null, [], [])[0], /chưa có trong/);
assert.deepStrictEqual(check(team, pr('baodddev', 'anything'), null, [file('apps/web-customer/src/a.tsx', 9)], []), []);
console.log('scope-check: tất cả test pass');
