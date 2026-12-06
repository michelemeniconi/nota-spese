'use strict';
// Sends the report from the person's own Outlook mailbox through Microsoft Graph,
// using the app registration's application permissions (Mail.Send, Mail.ReadWrite).
// Flow: create draft -> attach PDF (small: one POST; >3 MB: upload session) -> send.

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SMALL_LIMIT = 3 * 1024 * 1024 - 64 * 1024; // keep a margin under Graph's 3 MB
const CHUNK = 3 * 1024 * 1024; // multiple of 320 KiB is not required for Outlook sessions; <= 4 MB is
let cached = { token: null, exp: 0 };

function configured() {
  return !!(process.env.GRAPH_TENANT_ID && process.env.GRAPH_CLIENT_ID && process.env.GRAPH_CLIENT_SECRET);
}

async function token() {
  if (cached.token && Date.now() < cached.exp - 120000) return cached.token;
  const body = new URLSearchParams({
    client_id: process.env.GRAPH_CLIENT_ID,
    client_secret: process.env.GRAPH_CLIENT_SECRET,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });
  const r = await fetch(`https://login.microsoftonline.com/${process.env.GRAPH_TENANT_ID}/oauth2/v2.0/token`, { method: 'POST', body });
  const j = await r.json();
  if (!r.ok) throw new Error(`Token Microsoft non ottenuto: ${j.error_description || j.error || r.status}`);
  cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return cached.token;
}

async function graph(method, path, body) {
  const r = await fetch(GRAPH + path, {
    method,
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    let msg = t; try { msg = JSON.parse(t).error.message; } catch { /* keep text */ }
    const e = new Error(`Graph ${method} ${path.split('?')[0]}: ${r.status} ${msg}`); e.status = r.status; throw e;
  }
  return r.status === 202 || r.status === 204 ? null : r.json();
}

const addr = (list) => (list || []).map((a) => ({ emailAddress: { address: a } }));

/**
 * @param {{fromOid:string,to:string[],cc?:string[],subject:string,html:string,attachment?:{name:string,bytes:Buffer}}} m
 */
async function sendMail(m) {
  if (!configured()) throw new Error('Invio email non configurato (GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET).');
  const user = encodeURIComponent(m.fromOid);
  const draft = await graph('POST', `/users/${user}/messages`, {
    subject: m.subject,
    body: { contentType: 'HTML', content: m.html },
    toRecipients: addr(m.to),
    ccRecipients: addr(m.cc),
  });
  try {
    if (m.attachment) {
      const { name, bytes } = m.attachment;
      if (bytes.length <= SMALL_LIMIT) {
        await graph('POST', `/users/${user}/messages/${draft.id}/attachments`, {
          '@odata.type': '#microsoft.graph.fileAttachment', name, contentType: 'application/pdf',
          contentBytes: bytes.toString('base64'),
        });
      } else {
        const session = await graph('POST', `/users/${user}/messages/${draft.id}/attachments/createUploadSession`, {
          AttachmentItem: { attachmentType: 'file', name, size: bytes.length, contentType: 'application/pdf' },
        });
        for (let start = 0; start < bytes.length; start += CHUNK) {
          const end = Math.min(start + CHUNK, bytes.length) - 1;
          const r = await fetch(session.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(end - start + 1),
              'Content-Range': `bytes ${start}-${end}/${bytes.length}` },
            body: bytes.subarray(start, end + 1),
          });
          if (!r.ok) throw new Error(`Caricamento allegato non riuscito: ${r.status}`);
        }
      }
    }
    await graph('POST', `/users/${user}/messages/${draft.id}/send`);
  } catch (e) {
    await graph('DELETE', `/users/${user}/messages/${draft.id}`).catch(() => {});
    throw e;
  }
}

module.exports = { sendMail, configured };
