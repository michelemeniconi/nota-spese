'use strict';
// Reads the signed-in user from App Service built-in authentication ("Easy Auth").
// Easy Auth validates the Microsoft sign-in and injects x-ms-client-principal; it also
// strips any copy of that header sent by a client. The header is only trusted when the
// platform reports authentication as enabled (WEBSITE_AUTH_ENABLED), so a function app
// deployed without it fails closed instead of trusting forged headers.

const OID = 'http://schemas.microsoft.com/identity/claims/objectidentifier';
const EMAIL_TYPES = ['preferred_username', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/upn',
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress', 'email', 'upn'];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function parsePrincipal(headerValue) {
  const json = JSON.parse(Buffer.from(headerValue, 'base64').toString('utf8'));
  const claims = {};
  for (const c of json.claims || []) if (!(c.typ in claims)) claims[c.typ] = c.val;
  const oid = claims[OID] || claims.oid;
  const email = EMAIL_TYPES.map((t) => claims[t]).find(Boolean) || '';
  const name = claims.name || email;
  const tid = claims['http://schemas.microsoft.com/identity/claims/tenantid'] || claims.tid || '';
  return { oid, email: email.toLowerCase(), name, tid };
}

function adminList() {
  return String(process.env.ADMIN_EMAILS || '').split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
}

function getUser(request) {
  const header = request.headers.get('x-ms-client-principal');
  const easyAuthOn = String(process.env.WEBSITE_AUTH_ENABLED || '').toLowerCase() === 'true';
  let user = null;
  if (header && easyAuthOn) {
    user = parsePrincipal(header);
  } else if (process.env.DEV_USER_OID && !process.env.WEBSITE_SITE_NAME) {
    // Local development only (func start): never active once deployed to Azure.
    user = { oid: process.env.DEV_USER_OID, email: (process.env.DEV_USER_EMAIL || 'dev@localhost').toLowerCase(),
      name: process.env.DEV_USER_NAME || 'Sviluppo', tid: '' };
  }
  if (!user || !user.oid) throw new HttpError(401, 'Accesso richiesto.');
  const allowedTenant = process.env.GRAPH_TENANT_ID;
  if (allowedTenant && user.tid && user.tid !== allowedTenant) throw new HttpError(403, 'Account di un\'altra organizzazione.');
  user.isAdmin = adminList().includes(user.email);
  return user;
}

module.exports = { getUser, parsePrincipal, HttpError, adminList };
