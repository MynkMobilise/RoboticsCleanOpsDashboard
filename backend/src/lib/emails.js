// Email templates. Each returns { subject, html, text }. Plain inline styles so they render in Outlook and Gmail.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function layout({ heading, intro, button, url, after }) {
  const html = `<!doctype html><html><body style="margin:0;background:#EEF2F7;font-family:Segoe UI,Arial,sans-serif;color:#0E2346">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #DCE4EE">
<tr><td style="background:#002A64;padding:18px 28px;color:#fff;font-size:13px;letter-spacing:2px;text-transform:uppercase;font-weight:700">Robot Fleet Command <span style="color:#19D3F3">· CleanOps</span></td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 12px;font-size:20px;color:#002A64">${esc(heading)}</h1>
${intro.map((p) => `<p style="margin:0 0 12px;font-size:14.5px;line-height:1.55">${p}</p>`).join('')}
${url ? `<p style="margin:22px 0"><a href="${esc(url)}" style="display:inline-block;background:#002A64;color:#fff;text-decoration:none;padding:12px 22px;border-radius:9px;font-weight:700;font-size:14px">${esc(button)}</a></p>
<p style="margin:0 0 12px;font-size:12.5px;color:#5B6B84;line-height:1.5">If the button does not work, copy this link into your browser:<br><a href="${esc(url)}" style="color:#007E99;word-break:break-all">${esc(url)}</a></p>` : ''}
${after.map((p) => `<p style="margin:0 0 10px;font-size:12.5px;color:#5B6B84;line-height:1.5">${p}</p>`).join('')}
</td></tr></table>
<p style="font-size:11.5px;color:#8B98AC;margin:14px 0 0">© ${new Date().getFullYear()} Mobilise · Robotics CleanOps</p>
</td></tr></table></body></html>`;
  const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const text = [heading, '', ...intro.map(strip), ...(url ? ['', `${button}: ${url}`] : []), '', ...after.map(strip)].join('\n');
  return { html, text };
}

const hrs = (h) => (h % 24 === 0 ? `${h / 24} day${h === 24 ? '' : 's'}` : `${h} hours`);

export function inviteEmail({ name, tenantName, role, url, hours }) {
  const subject = `You're invited to ${tenantName} on Robot Fleet Command`;
  return {
    subject,
    ...layout({
      heading: `Welcome, ${name}`,
      intro: [
        `You have been added to <b>${esc(tenantName)}</b> on Robot Fleet Command as ${role === 'TENANT_ADMIN' ? '<b>tenant admin</b>' : 'a user'}.`,
        'Set your password to sign in and see your cleaning robot fleet.',
      ],
      button: 'Set my password', url,
      after: [`This link works once and expires in ${hrs(hours)}. If it has expired, ask your admin to send a new invite.`],
    }),
  };
}

export function resetEmail({ name, url, expires, byAdmin }) {
  return {
    subject: 'Reset your Robot Fleet Command password',
    ...layout({
      heading: 'Reset your password',
      intro: [byAdmin ? `Hi ${esc(name)}, an administrator sent you a link to choose a new password.` : `Hi ${esc(name)}, we received a request to reset your password.`],
      button: 'Choose a new password', url,
      after: [`This link works once and expires in ${expires}.`, 'If you did not ask for this, you can ignore this email; your password stays the same until you use the link.'],
    }),
  };
}

export function welcomeEmail({ name, tenantName, code, url }) {
  return {
    subject: `Your workspace ${tenantName} is ready`,
    ...layout({
      heading: `Welcome aboard, ${name}`,
      intro: [`Your workspace <b>${esc(tenantName)}</b> (ID <b>${esc(code)}</b>) is ready. You are its tenant admin.`, 'Sign in with the email and password you chose.'],
      button: 'Sign in', url,
      after: [],
    }),
  };
}

export function passwordChangedEmail({ name }) {
  return {
    subject: 'Your Robot Fleet Command password was changed',
    ...layout({
      heading: 'Password changed',
      intro: [`Hi ${esc(name)}, the password for your account was just changed.`],
      after: ['If this was not you, contact your organisation admin or Mobilise support right away.'],
    }),
  };
}
