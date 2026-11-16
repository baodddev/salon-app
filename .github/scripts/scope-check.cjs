// Kiểm tra PR vào dev: đúng người làm issue của mình, chỉ sửa file trong phạm vi được giao (.github/team.json).
// Trả về danh sách vi phạm; mảng rỗng = hợp lệ.
const match = (p, f) => (p.endsWith('/') ? f.startsWith(p) : f === p);
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

function ownerOf(members, file) {
  let best = null;
  let len = -1;
  for (const m of members) for (const p of m.paths) if (match(p, file) && p.length > len) { best = m; len = p.length; }
  return best;
}

/** pr: {author, branch}, issue: {number,state,labels[],assignees[]} | null, files: [{filename,previous_filename,status,deletions}], approvers: login[] */
function check(team, pr, issue, files, approvers) {
  const members = team.members;
  const lead = members.find((m) => m.lead);
  const me = members.find((m) => same(m.github, pr.author));
  if (!me) return [`Tài khoản @${pr.author} chưa có trong .github/team.json. Nhờ nhóm trưởng thêm vào.`];
  if (me.lead) return [];

  const errors = [];
  const n = /^[a-z]+\/(\d+)-/.exec(pr.branch)?.[1];
  if (!n) errors.push(`Tên nhánh "${pr.branch}" phải có dạng <loại>/<số-issue>-<mô-tả>, ví dụ feat/22-chi-nhanh.`);
  else if (!issue) errors.push(`Không tìm thấy issue #${n}.`);
  else {
    const owner = members.find((m) => issue.labels.includes(m.label));
    if (!issue.labels.includes(me.label)) errors.push(`Issue #${n} là việc của ${owner ? owner.tv : 'người khác'}, không phải của ${me.tv}.`);
    else if (issue.assignees.length && !issue.assignees.some((a) => same(a, pr.author))) errors.push(`Issue #${n} được giao cho ${issue.assignees.map((a) => '@' + a).join(', ')}.`);
    if (issue.state !== 'open') errors.push(`Issue #${n} đã đóng.`);
  }

  const ok = (m) => !!m && approvers.some((a) => same(a, m.github));
  for (const f of files) {
    for (const name of new Set([f.filename, f.previous_filename].filter(Boolean))) {
      if (team.free.some((p) => match(p, name))) continue;
      if (team.shared.some((p) => match(p, name))) {
        if ((f.deletions > 0 || f.status === 'removed' || f.status === 'renamed') && !ok(lead))
          errors.push(`${name}: file dùng chung chỉ được thêm dòng (đang xóa/sửa ${f.deletions} dòng). Cần nhóm trưởng approve.`);
        continue;
      }
      const o = ownerOf(members, name) || lead;
      if (o === me || ok(o)) continue;
      errors.push(`${name}: thuộc phạm vi ${o.tv}${o.github ? ` (@${o.github})` : ''}. Cần ${o.tv} approve PR.`);
    }
  }
  return errors;
}

// Chạy trong GitHub Actions (actions/github-script).
async function run({ github, context, core }) {
  const pr = context.payload.pull_request;
  if (!pr || pr.base.ref !== 'dev') return core.info('PR không nhắm vào dev, bỏ qua.');
  const { owner, repo } = context.repo;
  const status = (state, description) => github.rest.repos.createCommitStatus({
    owner, repo, sha: pr.head.sha, state, context: 'Kiểm tra phạm vi', description: description.slice(0, 139),
    target_url: `${context.serverUrl}/${owner}/${repo}/actions/runs/${context.runId}`,
  });

  let errors;
  try {
    // Luôn đọc cấu hình từ dev, không lấy từ PR, để PR không tự nới quyền của mình.
    const { data } = await github.rest.repos.getContent({ owner, repo, path: '.github/team.json', ref: 'dev' });
    const team = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
    const n = /^[a-z]+\/(\d+)-/.exec(pr.head.ref)?.[1];
    let issue = null;
    if (n) {
      try {
        const { data: i } = await github.rest.issues.get({ owner, repo, issue_number: +n });
        if (!i.pull_request) issue = { state: i.state, labels: i.labels.map((l) => (typeof l === 'string' ? l : l.name)), assignees: i.assignees.map((a) => a.login) };
      } catch (e) { if (e.status !== 404) throw e; }
    }
    const files = await github.paginate(github.rest.pulls.listFiles, { owner, repo, pull_number: pr.number, per_page: 100 });
    const reviews = await github.paginate(github.rest.pulls.listReviews, { owner, repo, pull_number: pr.number, per_page: 100 });
    const last = {};
    for (const r of reviews) if (r.user && r.state !== 'COMMENTED') last[r.user.login] = r.state;
    const approvers = Object.keys(last).filter((l) => last[l] === 'APPROVED');
    errors = check(team, { author: pr.user.login, branch: pr.head.ref }, issue, files, approvers);
  } catch (e) {
    errors = [`Lỗi khi kiểm tra: ${e.message}`];
  }

  if (errors.length) {
    await core.summary.addHeading('Vi phạm phân công').addList(errors).addRaw('Xem CONTRIBUTING.md mục 5.').write();
    await status('failure', `${errors.length} vi phạm: ${errors[0]}`);
    core.setFailed(errors.join('\n'));
  } else {
    await core.summary.addRaw('Đúng issue và phạm vi được giao.').write();
    await status('success', 'Đúng issue và phạm vi được giao');
  }
}

module.exports = { run, check };
