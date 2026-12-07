/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import type { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import os from 'os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import fs from 'fs';
import crypto from 'crypto';

const JSONBIN_TEMPORARILY_DISABLED = true;

interface AuthSession {
  sessionId: string;
  scanning: boolean;
  ipPrefix: string;
  detectedIp: string;
  unlocked: boolean;
  isTrusted?: boolean;
  trustedIps?: string[];
  unlockReason?: string;
  createdAt: number;
  updatedAt: number;
}

// In-memory session store
const sessions = new Map<string, AuthSession>();

// Persistent server-side trusted IPs
const TRUSTED_IPS_FILE = path.resolve(os.tmpdir(), 'roadto2000_trusted_ips.json');
const serverTrustedIps = new Set<string>();

// Load trusted IPs from disk
function loadTrustedIpsFromDisk() {
  try {
    if (fs.existsSync(TRUSTED_IPS_FILE)) {
      const raw = fs.readFileSync(TRUSTED_IPS_FILE, 'utf-8');
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        list.forEach((ip: string) => {
          if (typeof ip === 'string' && ip.trim().length >= 7) {
            serverTrustedIps.add(ip.trim());
          }
        });
      }
    }
  } catch (err) {
    console.warn('[RoadTo2000] Failed to load trusted IPs from disk:', err);
  }
}

// Save trusted IPs to disk
function saveTrustedIpsToDisk() {
  try {
    fs.writeFileSync(TRUSTED_IPS_FILE, JSON.stringify(Array.from(serverTrustedIps)), 'utf-8');
  } catch (err) {
    console.warn('[RoadTo2000] Failed to save trusted IPs to disk:', err);
  }
}

loadTrustedIpsFromDisk();

// Active SSE client connections per sessionId
type SSEListener = (session: AuthSession) => void;
const sessionListeners = new Map<string, Set<SSEListener>>();

function addSessionListener(sessionId: string, listener: SSEListener) {
  if (!sessionListeners.has(sessionId)) {
    sessionListeners.set(sessionId, new Set());
  }
  sessionListeners.get(sessionId)!.add(listener);
}

function removeSessionListener(sessionId: string, listener: SSEListener) {
  const set = sessionListeners.get(sessionId);
  if (set) {
    set.delete(listener);
    if (set.size === 0) {
      sessionListeners.delete(sessionId);
    }
  }
}

function broadcastSessionUpdate(session: AuthSession) {
  const set = sessionListeners.get(session.sessionId);
  if (set) {
    for (const listener of set) {
      try {
        listener(session);
      } catch (err) {
        console.warn('SSE broadcast error:', err);
      }
    }
  }
}

// Helper to mask IP prefix (e.g., 82.64.12.34 -> 82.64.***)
function formatIpPrefix(ip: string): string {
  const clean = ip.trim();
  if (!clean) return '***';
  if (clean.includes('.')) {
    const parts = clean.split('.');
    if (parts.length >= 2) {
      return `${parts[0]}.${parts[1]}.***`;
    }
  } else if (clean.includes(':')) {
    const parts = clean.split(':');
    if (parts.length >= 2) {
      return `${parts[0]}:${parts[1]}:***`;
    }
  }
  return clean.substring(0, Math.min(clean.length, 6)) + '***';
}

// Extract real client IP from Express request (handles Google Cloud Run, reverse proxies, and local)
function extractClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();

  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) return realIp.trim();

  const forwarded = req.headers['x-forwarded-for'];
  let ip = '';
  if (typeof forwarded === 'string') {
    ip = forwarded.split(',')[0].trim();
  } else if (Array.isArray(forwarded) && forwarded.length > 0) {
    ip = forwarded[0].trim();
  } else {
    ip = req.socket.remoteAddress || '';
  }
  if (ip.startsWith('::ffff:')) {
    ip = ip.replace('::ffff:', '');
  }
  return ip.trim();
}

// Verify if a client IP is trusted without trusting any client spoofing
function isServerIpTrusted(clientIp: string, sessionIps?: string[]): boolean {
  const clean = clientIp.trim();
  if (!clean) return false;

  const normalized = clean.startsWith('::ffff:') ? clean.replace('::ffff:', '') : clean;

  const pool = new Set<string>();
  serverTrustedIps.forEach((ip) => pool.add(ip.trim()));
  if (Array.isArray(sessionIps)) {
    sessionIps.forEach((ip) => {
      if (ip && typeof ip === 'string' && ip.trim().length >= 7) {
        pool.add(ip.trim());
      }
    });
  }

  for (const trusted of pool) {
    const cleanTrusted = trusted.startsWith('::ffff:') ? trusted.replace('::ffff:', '') : trusted;
    if (normalized === cleanTrusted) return true;
    if (cleanTrusted.endsWith('.*')) {
      const prefix = cleanTrusted.slice(0, -2);
      if (normalized.startsWith(prefix)) return true;
    }
  }
  return false;
}

// Find local LAN IPv4 address (e.g. 192.168.1.45)
function getLocalLanIp(): string {
  try {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
      const netList = interfaces[name];
      if (!netList) continue;
      for (const net of netList) {
        if (net.family === 'IPv4' && !net.internal) {
          return net.address;
        }
      }
    }
  } catch {}
  return '127.0.0.1';
}

// Periodic cleanup of sessions older than 45 minutes
setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now - session.createdAt > 45 * 60 * 1000) {
      sessions.delete(id);
      sessionListeners.delete(id);
    }
  }
}, 10 * 60 * 1000);

function resolveServerPort(): number {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port' && argv[i + 1]) {
      const parsed = parseInt(argv[i + 1], 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    if (argv[i].startsWith('--port=')) {
      const parsed = parseInt(argv[i].slice('--port='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }

  const isProd = process.env.NODE_ENV === 'production';
  const nginxPort = process.env.NGINX_PORT ? parseInt(process.env.NGINX_PORT, 10) : NaN;
  const defaultAppPort = process.env.DEFAULT_APP_PORT ? parseInt(process.env.DEFAULT_APP_PORT, 10) : 3000;
  const envPort = process.env.PORT ? parseInt(process.env.PORT, 10) : NaN;

  if (Number.isFinite(envPort) && envPort > 0) {
    // Avoid colliding with the reverse proxy when PORT inherits NGINX_PORT (e.g. 8080).
    if (Number.isFinite(nginxPort) && envPort === nginxPort) {
      return Number.isFinite(defaultAppPort) && defaultAppPort > 0 ? defaultAppPort : 3000;
    }
    return envPort;
  }

  if (!isProd && process.env.npm_config_port) {
    const npmPort = parseInt(process.env.npm_config_port, 10);
    if (Number.isFinite(npmPort) && npmPort > 0 && npmPort !== nginxPort) {
      return npmPort;
    }
  }

  return Number.isFinite(defaultAppPort) && defaultAppPort > 0 ? defaultAppPort : 3000;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  const PORT = resolveServerPort();
  const HOST = '0.0.0.0';
  const isProd = process.env.NODE_ENV === 'production';
  const isAiStudioProxy = Boolean(process.env.NGINX_PORT || process.env.CONTROL_PLANE_PORT);

  // Enforce HTTPS + HSTS on direct production public deployments (skip dev & local nginx proxies)
  app.use((req, res, next) => {
    const rawHost = String(req.headers.host || '').split(':')[0].toLowerCase();
    const isLocalHost =
      !rawHost ||
      rawHost === 'localhost' ||
      rawHost === '127.0.0.1' ||
      rawHost === '::1' ||
      rawHost === '0.0.0.0' ||
      rawHost.endsWith('.local') ||
      /^192\.168\.\d+\.\d+$/.test(rawHost) ||
      /^10\.\d+\.\d+\.\d+$/.test(rawHost) ||
      /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(rawHost);

    const forwardedProtoHeader = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const effectiveProto = forwardedProtoHeader || (req.secure ? 'https' : req.protocol);

    if (isProd && !isAiStudioProxy && !isLocalHost && effectiveProto === 'http' && req.headers.host) {
      res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
      return;
    }

    if (!isLocalHost && effectiveProto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json());

  // CORS middleware for seamless cross-device & cross-preview requests
  app.use((_req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Admin-Token');
    if (_req.method === 'OPTIONS') {
      res.sendStatus(200);
      return;
    }
    next();
  });

  // Persistent storage directory shared across TOTP, Admin tokens, User Sync, and Visitor Tracking
  const DATA_DIR = path.resolve(__dirname, 'data');
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn('[RoadTo2000] Could not create data dir, fallback to tmpdir:', err);
  }
  const storageDir = fs.existsSync(DATA_DIR) ? DATA_DIR : os.tmpdir();

  // Persistent ephemeral HMAC secret for Admin A2F session tokens
  const ADMIN_HMAC_KEY_FILE = path.resolve(storageDir, 'roadto2000_admin_hmac.key');
  let adminHmacSecret = '';
  try {
    if (fs.existsSync(ADMIN_HMAC_KEY_FILE)) {
      const existingKey = fs.readFileSync(ADMIN_HMAC_KEY_FILE, 'utf-8').trim();
      if (/^[a-f0-9]{64}$/i.test(existingKey)) {
        adminHmacSecret = existingKey;
      }
    }
    if (!adminHmacSecret) {
      adminHmacSecret = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(ADMIN_HMAC_KEY_FILE, adminHmacSecret, { encoding: 'utf-8', mode: 0o600 });
    }
  } catch {
    adminHmacSecret = crypto.randomBytes(32).toString('hex');
  }

  const MAX_ADMIN_SESSION_MS = 5 * 60 * 60 * 1000; // Strictly 5 hours max
  const A2F_REVOKE_COOLDOWN_MS = 5000; // 5-second mandatory lockout after global A2F kill switch
  const A2F_GLOBAL_STATE_FILE = path.resolve(storageDir, 'roadto2000_a2f_global_state.json');

  interface ServerGlobalA2fState {
    revokedAtMs: number;
    cooldownUntilMs: number;
    revocationCount: number;
    updatedBy?: string;
  }

  function loadGlobalA2fState(): ServerGlobalA2fState {
    try {
      if (fs.existsSync(A2F_GLOBAL_STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(A2F_GLOBAL_STATE_FILE, 'utf-8'));
        return {
          revokedAtMs: typeof parsed?.revokedAtMs === 'number' ? parsed.revokedAtMs : 0,
          cooldownUntilMs: typeof parsed?.cooldownUntilMs === 'number' ? parsed.cooldownUntilMs : 0,
          revocationCount: typeof parsed?.revocationCount === 'number' ? parsed.revocationCount : 0,
          ...(typeof parsed?.updatedBy === 'string' ? { updatedBy: parsed.updatedBy } : {}),
        };
      }
    } catch {}
    return { revokedAtMs: 0, cooldownUntilMs: 0, revocationCount: 0 };
  }

  let globalA2fState: ServerGlobalA2fState = loadGlobalA2fState();

  function saveGlobalA2fState() {
    try {
      fs.writeFileSync(A2F_GLOBAL_STATE_FILE, JSON.stringify(globalA2fState, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[RoadTo2000] Failed to save A2F global state:', err);
    }
  }

  function getA2fGlobalCooldownStatus(): { active: boolean; remainingSeconds: number } {
    const now = Date.now();
    if (globalA2fState.cooldownUntilMs > now) {
      return {
        active: true,
        remainingSeconds: Math.max(1, Math.ceil((globalA2fState.cooldownUntilMs - now) / 1000)),
      };
    }
    return { active: false, remainingSeconds: 0 };
  }

  function issueAdminToken(ttlMs = MAX_ADMIN_SESSION_MS): string {
    const effectiveTtl = Math.min(Math.max(60 * 1000, ttlMs), MAX_ADMIN_SESSION_MS);
    const now = Date.now();
    const payload = {
      scope: 'admin',
      iat: now,
      exp: now + effectiveTtl,
      nonce: crypto.randomBytes(8).toString('hex'),
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
    const sig = crypto.createHmac('sha256', adminHmacSecret).update(payloadB64).digest('base64url');
    return `${payloadB64}.${sig}`;
  }

  function verifyAdminToken(req: Request): boolean {
    try {
      const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
      const xHeader = typeof req.headers['x-admin-token'] === 'string' ? req.headers['x-admin-token'].trim() : '';
      const rawToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : xHeader;
      if (!rawToken || !rawToken.includes('.')) return false;
      const parts = rawToken.split('.');
      if (parts.length !== 2) return false;
      const [payloadB64, sigB64] = parts;
      if (!payloadB64 || !sigB64) return false;

      const expectedSig = crypto.createHmac('sha256', adminHmacSecret).update(payloadB64).digest('base64url');
      const sigBuf = Buffer.from(sigB64);
      const expectedBuf = Buffer.from(expectedSig);
      if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        return false;
      }

      const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
      if (!payload || payload.scope !== 'admin' || typeof payload.exp !== 'number') return false;
      const iat = typeof payload.iat === 'number' ? payload.iat : 0;
      if (payload.exp - iat > MAX_ADMIN_SESSION_MS + 5000) return false;
      if (globalA2fState.revokedAtMs > 0 && iat <= globalA2fState.revokedAtMs) return false;
      return payload.exp > Date.now();
    } catch {
      return false;
    }
  }

  // 1. Client IP lookup endpoint
  app.get('/api/auth/client-ip', (req: Request, res: Response) => {
    const ip = extractClientIp(req);
    res.json({
      ip,
      ipPrefix: formatIpPrefix(ip),
      isTrusted: isServerIpTrusted(ip),
    });
  });

  // 2. Server info (LAN address for seamless mobile QR scan on local network)
  app.get('/api/auth/server-info', (_req: Request, res: Response) => {
    const lanIp = getLocalLanIp();
    res.json({
      lanIp,
      port: PORT,
    });
  });

  // 3. Trusted IPs management endpoints (strictly server-stored, not from URL parameters!)
  app.get('/api/auth/trusted-ips', (_req: Request, res: Response) => {
    res.json({
      trustedIps: Array.from(serverTrustedIps),
    });
  });

  app.post('/api/auth/trusted-ips', (req: Request, res: Response) => {
    const { ips, ip, action } = req.body || {};
    if (Array.isArray(ips)) {
      serverTrustedIps.clear();
      ips.forEach((item) => {
        if (typeof item === 'string' && item.trim().length >= 7) {
          serverTrustedIps.add(item.trim());
        }
      });
      saveTrustedIpsToDisk();
      res.json({ success: true, count: serverTrustedIps.size });
      return;
    }

    if (ip && typeof ip === 'string') {
      const cleanIp = ip.trim();
      if (action === 'remove') {
        serverTrustedIps.delete(cleanIp);
      } else if (cleanIp.length >= 7) {
        serverTrustedIps.add(cleanIp);
      }
      saveTrustedIpsToDisk();
      res.json({ success: true, count: serverTrustedIps.size });
      return;
    }

    res.status(400).json({ error: 'Invalid payload' });
  });

  // 4. Initialize auth session (called by desktop PC when opening 2FA modal)
  app.post('/api/auth/session/init', (req: Request, res: Response) => {
    const { sessionId, trustedIps } = req.body || {};
    if (!sessionId || typeof sessionId !== 'string') {
      res.status(400).json({ error: 'sessionId required' });
      return;
    }

    // Sync any trusted IPs from desktop to server
    if (Array.isArray(trustedIps)) {
      trustedIps.forEach((item: string) => {
        if (typeof item === 'string' && item.trim().length >= 7) {
          serverTrustedIps.add(item.trim());
        }
      });
      saveTrustedIpsToDisk();
    }

    let session = sessions.get(sessionId);
    if (!session) {
      session = {
        sessionId,
        scanning: false,
        ipPrefix: '',
        detectedIp: '',
        unlocked: false,
        isTrusted: false,
        trustedIps: Array.isArray(trustedIps) ? trustedIps : [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      sessions.set(sessionId, session);
    } else if (Array.isArray(trustedIps)) {
      session.trustedIps = trustedIps;
    }

    res.json({ success: true, session });
  });

  // 5. Smartphone reports QR code scan start (live presence detection)
  // CRITICAL: Uses actual TCP/HTTP connection IP. Never trusts URL parameters!
  app.post('/api/auth/session/scan', (req: Request, res: Response) => {
    const { sessionId } = req.body || {};
    if (!sessionId || typeof sessionId !== 'string') {
      res.status(400).json({ error: 'sessionId required' });
      return;
    }

    // Extract real client IP of the connecting phone
    const realClientIp = extractClientIp(req);
    const prefix = formatIpPrefix(realClientIp || 'Mobile');

    let session = sessions.get(sessionId);
    const isTrusted = isServerIpTrusted(realClientIp, session?.trustedIps);

    if (!session) {
      session = {
        sessionId,
        scanning: true,
        ipPrefix: prefix,
        detectedIp: realClientIp,
        unlocked: false,
        isTrusted,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    } else {
      session.scanning = true;
      session.ipPrefix = prefix;
      session.detectedIp = realClientIp;
      session.isTrusted = isTrusted;
      session.updatedAt = Date.now();
    }

    sessions.set(sessionId, session);
    broadcastSessionUpdate(session);

    res.json({
      success: true,
      sessionId,
      ip: realClientIp,
      ipPrefix: prefix,
      isTrusted,
      scanning: true,
    });
  });

// Deterministic 6-digit session activation code generator
function generateSessionValidationCode(sessionId: string): string {
  let sum = 0;
  for (let i = 0; i < sessionId.length; i++) {
    sum = (sum * 31 + sessionId.charCodeAt(i)) % 900000;
  }
  return (100000 + (sum % 900000)).toString();
}

  // 6. Smartphone unlocks remote session (after typing password or trusted IP)
  app.post('/api/auth/session/unlock', (req: Request, res: Response) => {
    const globalCooldown = getA2fGlobalCooldownStatus();
    if (globalCooldown.active) {
      res.status(429).json({
        success: false,
        locked: true,
        cooldown: true,
        remainingSeconds: globalCooldown.remainingSeconds,
        error: `Déconnexion globale A2F en cours. Reprise possible dans ${globalCooldown.remainingSeconds}s.`,
      });
      return;
    }

    const { sessionId, reason } = req.body || {};
    if (!sessionId || typeof sessionId !== 'string') {
      res.status(400).json({ error: 'sessionId required' });
      return;
    }

    const realClientIp = extractClientIp(req);
    let session = sessions.get(sessionId);

    if (!session) {
      session = {
        sessionId,
        scanning: true,
        ipPrefix: formatIpPrefix(realClientIp),
        detectedIp: realClientIp,
        unlocked: true,
        unlockReason: reason || 'remote',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    } else {
      session.unlocked = true;
      session.unlockReason = reason || 'remote';
      session.updatedAt = Date.now();
    }

    sessions.set(sessionId, session);
    broadcastSessionUpdate(session);

    res.json({
      success: true,
      sessionId,
      unlocked: true,
      reason: session.unlockReason,
      adminToken: issueAdminToken(),
    });
  });

const TOTP_ROTATION_VERSION = 3;
const DEFAULT_TOTP_SECRET = 'BKEN3KF7SV47667G';
const TOTP_CLOUD_BIN_ID = '6af9f1d7ffd5d16053c38f30';
const TOTP_CLOUD_API_KEY = '$2a$10$nOO6WNU996CcWwBht/K8MuDshQsOPktO28uEy.WTBESmEHAsRjcZy';
const TOTP_CONFIG_FILE = path.resolve(storageDir, 'roadto2000_totp_config.json');

interface ServerTotpConfig {
  secret: string;
  enrolled: boolean;
  isCustom: boolean;
  rotationVersion: number;
  updatedAt: number;
}

let lastCloudTotpPullAt = 0;

function loadServerTotpConfig(): ServerTotpConfig {
  try {
    if (fs.existsSync(TOTP_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TOTP_CONFIG_FILE, 'utf-8'));
      const cleanSec = typeof parsed?.secret === 'string'
        ? parsed.secret.trim().toUpperCase().replace(/[^A-Z2-7]/g, '')
        : '';
      if (cleanSec.length >= 16 && parsed?.rotationVersion === TOTP_ROTATION_VERSION) {
        return {
          secret: cleanSec,
          enrolled: parsed.enrolled === true,
          isCustom: Boolean(parsed.isCustom) && cleanSec !== DEFAULT_TOTP_SECRET,
          rotationVersion: TOTP_ROTATION_VERSION,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
        };
      }
    }
  } catch {}
  return {
    secret: DEFAULT_TOTP_SECRET,
    enrolled: false,
    isCustom: false,
    rotationVersion: TOTP_ROTATION_VERSION,
    updatedAt: 0,
  };
}

function saveServerTotpConfig(cfg: ServerTotpConfig): void {
  try {
    fs.writeFileSync(TOTP_CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[RoadTo2000] Failed to save TOTP config:', err);
  }
}

async function pullTotpConfigFromCloud(force = false): Promise<ServerTotpConfig> {
  const local = loadServerTotpConfig();
  if (JSONBIN_TEMPORARILY_DISABLED) return local;
  const now = Date.now();
  if (!force && now - lastCloudTotpPullAt < 5000) return local;

  try {
    const res = await fetch(`https://api.jsonbin.io/v3/b/${TOTP_CLOUD_BIN_ID}/latest`, {
      headers: {
        'X-Master-Key': TOTP_CLOUD_API_KEY,
        'X-Access-Key': TOTP_CLOUD_API_KEY,
      },
    });
    if (res.ok) {
      lastCloudTotpPullAt = Date.now();
      const body = await res.json();
      const t = (body?.record || body)?.totpConfig;
      if (
        t &&
        t.rotationVersion === TOTP_ROTATION_VERSION &&
        typeof t.secret === 'string'
      ) {
        const cleanSec = t.secret.trim().toUpperCase().replace(/[^A-Z2-7]/g, '');
        if (cleanSec.length >= 16 && (t.updatedAt || 0) >= (local.updatedAt || 0)) {
          const merged: ServerTotpConfig = {
            secret: cleanSec,
            enrolled: Boolean(t.enrolled),
            isCustom: cleanSec !== DEFAULT_TOTP_SECRET,
            rotationVersion: TOTP_ROTATION_VERSION,
            updatedAt: typeof t.updatedAt === 'number' ? t.updatedAt : Date.now(),
          };
          saveServerTotpConfig(merged);
          return merged;
        }
      }
    }
  } catch {}
  return local;
}

async function pushTotpConfigToCloud(cfg: ServerTotpConfig): Promise<boolean> {
  if (JSONBIN_TEMPORARILY_DISABLED) return false;
  try {
    const headers: Record<string, string> = {
      'X-Master-Key': TOTP_CLOUD_API_KEY,
      'X-Access-Key': TOTP_CLOUD_API_KEY,
    };
    let remoteRecord: Record<string, any> = {};
    const latestRes = await fetch(`https://api.jsonbin.io/v3/b/${TOTP_CLOUD_BIN_ID}/latest`, { headers });
    if (latestRes.ok) {
      const body = await latestRes.json();
      remoteRecord = body?.record || body || {};
    }
    const mergedPayload = {
      ...remoteRecord,
      totpConfig: cfg,
    };
    const putRes = await fetch(`https://api.jsonbin.io/v3/b/${TOTP_CLOUD_BIN_ID}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(mergedPayload),
    });
    if (putRes.ok) {
      lastCloudTotpPullAt = Date.now();
      return true;
    }
  } catch {}
  return false;
}

function base32ToBuffer(base32: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (let i = 0; i < base32.length; i++) {
    const val = alphabet.indexOf(base32[i].toUpperCase());
    if (val === -1) continue;
    value = (value << 5) | val;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function verifyServerTotpCode(candidate: string, secret?: string): boolean {
  const clean = candidate.trim().replace(/\D/g, '');
  if (clean.length !== 6) return false;
  const activeSecret = secret || loadServerTotpConfig().secret || DEFAULT_TOTP_SECRET;
  const keyBuffer = base32ToBuffer(activeSecret);
  const now = Date.now();

  for (const offset of [0, -30000, 30000, -60000, 60000, -90000, 90000]) {
    const epoch = Math.floor((now + offset) / 1000);
    const timeStep = Math.floor(epoch / 30);
    const timeBuffer = Buffer.alloc(8);
    timeBuffer.writeBigInt64BE(BigInt(timeStep), 0);

    const hmac = crypto.createHmac('sha1', keyBuffer).update(timeBuffer).digest();
    const off = hmac[hmac.length - 1] & 0x0f;
    const binary =
      ((hmac[off] & 0x7f) << 24) |
      ((hmac[off + 1] & 0xff) << 16) |
      ((hmac[off + 2] & 0xff) << 8) |
      (hmac[off + 3] & 0xff);
    const expected = (binary % 1000000).toString().padStart(6, '0');
    if (clean === expected) return true;
  }
  return false;
}

  // 6a. Server TOTP Configuration, Verification & Sync Endpoints
  app.get('/api/auth/totp/config', async (req: Request, res: Response) => {
    const force = req.query.force === '1' || req.query.force === 'true';
    const cfg = await pullTotpConfigFromCloud(force);
    res.json({
      success: true,
      secret: cfg.secret,
      enrolled: cfg.enrolled,
      isCustom: cfg.isCustom,
      rotationVersion: cfg.rotationVersion,
      serverTime: Date.now(),
    });
  });

  app.post('/api/auth/totp/sync', async (req: Request, res: Response) => {
    const { secret, enrolled } = req.body || {};
    const cleanSec = typeof secret === 'string'
      ? secret.trim().toUpperCase().replace(/[^A-Z2-7]/g, '')
      : DEFAULT_TOTP_SECRET;

    if (cleanSec.length < 16) {
      res.status(400).json({ success: false, error: 'Secret Base32 invalide' });
      return;
    }

    const next: ServerTotpConfig = {
      secret: cleanSec,
      enrolled: Boolean(enrolled),
      isCustom: cleanSec !== DEFAULT_TOTP_SECRET,
      rotationVersion: TOTP_ROTATION_VERSION,
      updatedAt: Date.now(),
    };
    saveServerTotpConfig(next);
    const cloudSynced = await pushTotpConfigToCloud(next);
    res.json({ success: true, cloudSynced, ...next });
  });

  // Anti-spam / brute-force progressive lockout for 2FA TOTP & session code endpoints
  const totpAttemptTracker = new Map<
    string,
    { consecutiveFailures: number; lockedUntil: number; lastFailureAt: number }
  >();
  const TOTP_RESET_WINDOW_MS = 15 * 60 * 1000;

  function getTotpRateLimitKey(req: Request): string {
    const ip = extractClientIp(req);
    return ip && ip.length >= 3 ? ip : 'global_client';
  }

  function checkTotpRateLimit(req: Request): { locked: boolean; remainingSeconds: number } {
    const key = getTotpRateLimitKey(req);
    const entry = totpAttemptTracker.get(key);
    if (!entry) return { locked: false, remainingSeconds: 0 };
    const now = Date.now();
    if (entry.lockedUntil > now) {
      return {
        locked: true,
        remainingSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
      };
    }
    if (now - entry.lastFailureAt > TOTP_RESET_WINDOW_MS) {
      totpAttemptTracker.delete(key);
    }
    return { locked: false, remainingSeconds: 0 };
  }

  function recordTotpFailureServer(req: Request): { locked: boolean; remainingSeconds: number } {
    const key = getTotpRateLimitKey(req);
    const now = Date.now();
    const prev = totpAttemptTracker.get(key);
    const baseFailures =
      prev && now - prev.lastFailureAt <= TOTP_RESET_WINDOW_MS ? prev.consecutiveFailures : 0;
    const nextFailures = baseFailures + 1;
    let lockoutSeconds = 0;
    if (nextFailures === 4) lockoutSeconds = 30;
    else if (nextFailures === 5) lockoutSeconds = 60;
    else if (nextFailures === 6) lockoutSeconds = 120;
    else if (nextFailures >= 7) lockoutSeconds = 300;

    const lockedUntil = lockoutSeconds > 0 ? now + lockoutSeconds * 1000 : 0;
    totpAttemptTracker.set(key, {
      consecutiveFailures: nextFailures,
      lockedUntil,
      lastFailureAt: now,
    });
    return {
      locked: lockoutSeconds > 0,
      remainingSeconds: lockoutSeconds,
    };
  }

  function clearTotpFailuresServer(req: Request): void {
    totpAttemptTracker.delete(getTotpRateLimitKey(req));
  }

  // 6a-bis Global A2F Revocation & 5s Cooldown Endpoints
  app.get('/api/auth/a2f/status', (_req: Request, res: Response) => {
    const cooldown = getA2fGlobalCooldownStatus();
    res.json({
      success: true,
      revokedAtMs: globalA2fState.revokedAtMs,
      cooldownUntilMs: globalA2fState.cooldownUntilMs,
      revocationCount: globalA2fState.revocationCount,
      cooldownActive: cooldown.active,
      remainingSeconds: cooldown.remainingSeconds,
      maxSessionHours: 5,
      serverTime: Date.now(),
    });
  });

  app.post('/api/auth/a2f/revoke-all', (req: Request, res: Response) => {
    if (!verifyAdminToken(req)) {
      res.status(401).json({ error: 'Authentification Administrateur A2F requise' });
      return;
    }

    const now = Date.now();
    globalA2fState = {
      revokedAtMs: now,
      cooldownUntilMs: now + A2F_REVOKE_COOLDOWN_MS,
      revocationCount: (globalA2fState.revocationCount || 0) + 1,
      updatedBy: 'admin_a2f',
    };
    saveGlobalA2fState();

    // Disconnect any active remote QR/A2F pairing sessions simultaneously
    for (const [id, sess] of sessions.entries()) {
      const revokedSession: AuthSession = {
        ...sess,
        unlocked: false,
        unlockReason: 'global_revoked',
        updatedAt: now,
      };
      sessions.set(id, revokedSession);
      broadcastSessionUpdate(revokedSession);
    }
    sessions.clear();

    // Also reflect revoked Admin status on live express visitors
    for (const key of Object.keys(visitorStore.visitors)) {
      if (visitorStore.visitors[key]?.isAdminActive) {
        visitorStore.visitors[key].isAdminActive = false;
      }
    }
    saveVisitorStore(true);

    res.json({
      success: true,
      revokedAtMs: globalA2fState.revokedAtMs,
      cooldownUntilMs: globalA2fState.cooldownUntilMs,
      revocationCount: globalA2fState.revocationCount,
      remainingSeconds: Math.ceil(A2F_REVOKE_COOLDOWN_MS / 1000),
      serverTime: now,
    });
  });

  app.post('/api/auth/totp/verify', async (req: Request, res: Response) => {
    const globalCooldown = getA2fGlobalCooldownStatus();
    if (globalCooldown.active) {
      res.status(429).json({
        valid: false,
        locked: true,
        cooldown: true,
        remainingSeconds: globalCooldown.remainingSeconds,
        error: `Déconnexion globale A2F en cours. Reprise possible dans ${globalCooldown.remainingSeconds}s.`,
        serverTime: Date.now(),
      });
      return;
    }

    const limit = checkTotpRateLimit(req);
    if (limit.locked) {
      res.status(429).json({
        valid: false,
        locked: true,
        remainingSeconds: limit.remainingSeconds,
        error: `Trop de tentatives A2F. Patientez ${limit.remainingSeconds}s avant de réessayer.`,
        serverTime: Date.now(),
      });
      return;
    }

    const { code, secret: clientSecret } = req.body || {};
    const cleanCode = String(code || '').trim().replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      res.json({ valid: false, error: 'Code à 6 chiffres requis' });
      return;
    }

    const cfg = await pullTotpConfigFromCloud(false);
    if (verifyServerTotpCode(cleanCode, cfg.secret)) {
      clearTotpFailuresServer(req);
      res.json({ valid: true, activeSecret: cfg.secret, adminToken: issueAdminToken(), serverTime: Date.now() });
      return;
    }

    const cleanClient = typeof clientSecret === 'string'
      ? clientSecret.trim().toUpperCase().replace(/[^A-Z2-7]/g, '')
      : '';
    if (cleanClient.length >= 16 && verifyServerTotpCode(cleanCode, cleanClient)) {
      clearTotpFailuresServer(req);
      res.json({ valid: true, activeSecret: cleanClient, adminToken: issueAdminToken(), serverTime: Date.now() });
      return;
    }

    if (!cfg.isCustom && verifyServerTotpCode(cleanCode, DEFAULT_TOTP_SECRET)) {
      clearTotpFailuresServer(req);
      res.json({ valid: true, activeSecret: DEFAULT_TOTP_SECRET, adminToken: issueAdminToken(), serverTime: Date.now() });
      return;
    }

    const penalty = recordTotpFailureServer(req);
    if (penalty.locked) {
      res.status(429).json({
        valid: false,
        locked: true,
        remainingSeconds: penalty.remainingSeconds,
        error: `Trop de tentatives A2F incorrectes. Blocage temporaire de ${penalty.remainingSeconds}s.`,
        serverTime: Date.now(),
      });
      return;
    }

    res.json({ valid: false, serverTime: Date.now() });
  });

  // Exchange a freshly validated TOTP code (or verified local secret check) for a signed Admin token
  app.post('/api/auth/admin-session/issue', async (req: Request, res: Response) => {
    const globalCooldown = getA2fGlobalCooldownStatus();
    if (globalCooldown.active) {
      res.status(429).json({
        success: false,
        locked: true,
        cooldown: true,
        remainingSeconds: globalCooldown.remainingSeconds,
        error: `Déconnexion globale A2F en cours. Reprise possible dans ${globalCooldown.remainingSeconds}s.`,
      });
      return;
    }

    const limit = checkTotpRateLimit(req);
    if (limit.locked) {
      res.status(429).json({ success: false, locked: true, remainingSeconds: limit.remainingSeconds });
      return;
    }
    const { code } = req.body || {};
    const cleanCode = String(code || '').trim().replace(/\D/g, '');
    const cfg = loadServerTotpConfig();
    if (verifyServerTotpCode(cleanCode, cfg.secret) || (!cfg.isCustom && verifyServerTotpCode(cleanCode, DEFAULT_TOTP_SECRET))) {
      clearTotpFailuresServer(req);
      res.json({ success: true, adminToken: issueAdminToken() });
      return;
    }
    recordTotpFailureServer(req);
    res.status(401).json({ success: false, error: 'Code A2F invalide' });
  });

  // 6b. Verify 6-digit activation code or TOTP code submitted from desktop or phone
  app.post('/api/auth/session/verify-code', (req: Request, res: Response) => {
    const globalCooldown = getA2fGlobalCooldownStatus();
    if (globalCooldown.active) {
      res.status(429).json({
        success: false,
        locked: true,
        cooldown: true,
        remainingSeconds: globalCooldown.remainingSeconds,
        error: `Déconnexion globale A2F en cours. Reprise possible dans ${globalCooldown.remainingSeconds}s.`,
      });
      return;
    }

    const limit = checkTotpRateLimit(req);
    if (limit.locked) {
      res.status(429).json({
        success: false,
        locked: true,
        remainingSeconds: limit.remainingSeconds,
        error: `Trop de tentatives A2F. Patientez ${limit.remainingSeconds}s avant de réessayer.`,
      });
      return;
    }

    const { sessionId, code } = req.body || {};
    if (!sessionId || typeof sessionId !== 'string') {
      res.status(400).json({ error: 'sessionId required' });
      return;
    }

    const cleanCode = String(code || '').trim().replace(/\D/g, '');
    const expected = generateSessionValidationCode(sessionId);
    const isTotpValid = verifyServerTotpCode(cleanCode);

    if (cleanCode === expected || isTotpValid) {
      clearTotpFailuresServer(req);
      const realClientIp = extractClientIp(req);
      const unlockReason = isTotpValid ? 'totp_authenticator' : 'activation_code';
      let session = sessions.get(sessionId);
      if (!session) {
        session = {
          sessionId,
          scanning: true,
          ipPrefix: isTotpValid ? 'Authenticator' : formatIpPrefix(realClientIp),
          detectedIp: realClientIp,
          unlocked: true,
          unlockReason,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
      } else {
        session.unlocked = true;
        session.unlockReason = unlockReason;
        session.updatedAt = Date.now();
      }

      sessions.set(sessionId, session);
      broadcastSessionUpdate(session);

      res.json({ success: true, unlocked: true, reason: unlockReason, adminToken: issueAdminToken() });
      return;
    }

    const penalty = recordTotpFailureServer(req);
    if (penalty.locked) {
      res.status(429).json({
        success: false,
        locked: true,
        remainingSeconds: penalty.remainingSeconds,
        error: `Trop de tentatives A2F incorrectes. Blocage temporaire de ${penalty.remainingSeconds}s.`,
      });
      return;
    }

    res.status(401).json({ success: false, error: 'Code d\'activation incorrect' });
  });

  // 7. Polling endpoint for session status
  app.get('/api/auth/session/status', (req: Request, res: Response) => {
    const sessionId = String(req.query.sessionId || '');
    if (!sessionId) {
      res.status(400).json({ error: 'sessionId required' });
      return;
    }

    const session = sessions.get(sessionId);
    if (!session) {
      res.json({
        sessionId,
        scanning: false,
        ipPrefix: '',
        unlocked: false,
        isTrusted: false,
      });
      return;
    }

    const revokedAfterSession =
      globalA2fState.revokedAtMs > 0 && session.updatedAt <= globalA2fState.revokedAtMs;
    const cooldown = getA2fGlobalCooldownStatus();

    res.json({
      sessionId: session.sessionId,
      scanning: session.scanning,
      ipPrefix: session.ipPrefix,
      detectedIp: session.detectedIp,
      unlocked: !revokedAfterSession && session.unlocked,
      isTrusted: session.isTrusted,
      unlockReason: session.unlockReason,
      updatedAt: session.updatedAt,
      ...(session.unlocked && !revokedAfterSession && !cooldown.active
        ? { adminToken: issueAdminToken() }
        : {}),
    });
  });

  // 7b. Server-Sent Events (SSE) stream for instant real-time push to desktop
  app.get('/api/auth/session/events', (req: Request, res: Response) => {
    const sessionId = String(req.query.sessionId || '');
    if (!sessionId) {
      res.status(400).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    // Send immediate initial status
    const current = sessions.get(sessionId) || {
      sessionId,
      scanning: false,
      ipPrefix: '',
      detectedIp: '',
      unlocked: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    res.write(`data: ${JSON.stringify(current)}\n\n`);

    const listener: SSEListener = (data) => {
      try {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      } catch {}
    };

    addSessionListener(sessionId, listener);

    // Keepalive ping every 10s to prevent proxy connection drops
    const keepAliveTimer = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {}
    }, 10000);

    req.on('close', () => {
      clearInterval(keepAliveTimer);
      removeSessionListener(sessionId, listener);
    });
  });

  // 8. User Persistent Cloud Sync API (Syncs history & settings between PC & Phone)
  function getUserDataFilePath(username: string): string {
    const clean = (username || 'default').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const preferredDir = fs.existsSync(DATA_DIR) ? DATA_DIR : os.tmpdir();
    return path.resolve(preferredDir, `roadto2000_userdata_${clean}.json`);
  }

  // Merge helper: preserves 1 record per calendar day (Europe/Paris local date), never drops remote days unless replaceExact is true
  function normalizeDayKey(timestamp: string): string | null {
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return null;
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Paris',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(d);
      if (/^\d{4}-\d{2}-\d{2}$/.test(parts)) return parts;
    } catch {}
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function mergeHistoryRecords(primary: any[], secondary: any[], username: string): any[] {
    const byDay = new Map<string, any>();

    // Process secondary first, then primary so primary wins on conflicts while preserving missing fields like puzzles/note
    const insertList = (list: any[], overwrite: boolean) => {
      for (const r of list) {
        if (!r || typeof r.bestRating !== 'number' || r.bestRating <= 0) continue;
        if (username === 'alpharomeo1500' && r.bestRating === 1938) continue;
        if (r.username && String(r.username).trim().toLowerCase() !== username) continue;

        const dayKey = normalizeDayKey(r.timestamp);
        if (!dayKey) continue;

        const existing = byDay.get(dayKey);
        if (!existing) {
          byDay.set(dayKey, { ...r, username });
        } else if (overwrite) {
          byDay.set(dayKey, {
            ...existing,
            ...r,
            username,
            puzzles: r.puzzles ?? existing.puzzles ?? null,
            puzzlesConfirmed:
              typeof r.puzzlesConfirmed === 'boolean'
                ? r.puzzlesConfirmed
                : existing.puzzlesConfirmed,
            puzzlesUpdatedAt: r.puzzlesUpdatedAt ?? existing.puzzlesUpdatedAt ?? null,
            note: r.note ?? existing.note,
          });
        } else {
          // Existing (primary) stays authoritative, only backfill missing optional fields
          byDay.set(dayKey, {
            ...r,
            ...existing,
            username,
            puzzles: existing.puzzles ?? r.puzzles ?? null,
            puzzlesConfirmed:
              typeof existing.puzzlesConfirmed === 'boolean'
                ? existing.puzzlesConfirmed
                : r.puzzlesConfirmed,
            puzzlesUpdatedAt: existing.puzzlesUpdatedAt ?? r.puzzlesUpdatedAt ?? null,
            note: existing.note ?? r.note,
          });
        }
      }
    };

    insertList(Array.isArray(secondary) ? secondary : [], false);
    insertList(Array.isArray(primary) ? primary : [], true);

    return Array.from(byDay.values())
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 500);
  }

  function computeRecordVerificationHash(r: any, username: string): string {
    const clean = (username || 'alpharomeo1500').trim().toLowerCase();
    const dayKey = normalizeDayKey(r?.timestamp || '') || '';
    return `${clean}|${dayKey}|${r?.bullet ?? ''}|${r?.blitz ?? ''}|${r?.rapid ?? ''}|${r?.puzzles ?? ''}|${r?.bestRating ?? ''}|${r?.bestMode ?? ''}`;
  }

  function buildConfirmedDayHashes(records: any[], username: string): Record<string, string> {
    const map: Record<string, string> = {};
    if (!Array.isArray(records)) return map;
    for (const r of records) {
      if (!r || !r.timestamp) continue;
      const dayKey = normalizeDayKey(r.timestamp);
      if (!dayKey) continue;
      map[dayKey] = computeRecordVerificationHash(r, username);
    }
    return map;
  }

  app.get('/api/user-data/:username', (req: Request, res: Response) => {
    try {
      const username = (req.params.username || '').trim().toLowerCase();
      if (!username) {
        res.status(400).json({ error: 'Username required' });
        return;
      }
      const userCfg = getJsonBinUserConfig(username);
      const filePath = getUserDataFilePath(username);
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const data = JSON.parse(raw);
        res.json({
          success: true,
          username,
          history: Array.isArray(data.history) ? data.history : [],
          settings: data.settings || null,
          lastUpdated: data.lastUpdated || 0,
          jsonBinLastSyncTime: userCfg.lastSyncTime || null,
          jsonBinRemoteUpdatedAt: userCfg.remoteUpdatedAt || null,
          jsonBinStatus: userCfg.lastStatus,
          confirmedDayHashes: userCfg.confirmedDayHashes || {},
        });
        return;
      }
      res.json({
        success: true,
        username,
        history: [],
        settings: null,
        lastUpdated: 0,
        jsonBinLastSyncTime: userCfg.lastSyncTime || null,
        jsonBinRemoteUpdatedAt: userCfg.remoteUpdatedAt || null,
        jsonBinStatus: userCfg.lastStatus,
        confirmedDayHashes: userCfg.confirmedDayHashes || {},
      });
    } catch (err: any) {
      console.error('[RoadTo2000] Failed to read user data:', err);
      res.status(500).json({ error: 'Failed to read user data' });
    }
  });

  app.post('/api/user-data/:username', async (req: Request, res: Response) => {
    try {
      const username = (req.params.username || '').trim().toLowerCase();
      if (!username) {
        res.status(400).json({ error: 'Username required' });
        return;
      }

      const {
        history: incomingHistory,
        settings: incomingSettings,
        forcePush = false,
        replaceExact = false,
        binId: overrideBinId,
        apiKey: overrideApiKey,
      } = req.body || {};

      // Persist user-specific bin overrides if provided by client
      if (typeof overrideBinId === 'string' && overrideBinId.trim()) {
        updateJsonBinUserConfig(username, {
          binId: overrideBinId.trim(),
          ...(typeof overrideApiKey === 'string' && overrideApiKey.trim()
            ? { apiKey: overrideApiKey.trim() }
            : {}),
        });
      }

      const filePath = getUserDataFilePath(username);
      let existingHistory: any[] = [];
      let existingSettings: any = null;

      if (fs.existsSync(filePath)) {
        try {
          const raw = fs.readFileSync(filePath, 'utf-8');
          const data = JSON.parse(raw);
          if (Array.isArray(data.history)) existingHistory = data.history;
          if (data.settings) existingSettings = data.settings;
        } catch {}
      }

      const incomingList = Array.isArray(incomingHistory) ? incomingHistory : [];
      const finalHistory = replaceExact
        ? incomingList
            .filter((r) => r && typeof r.bestRating === 'number' && r.bestRating > 0)
            .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
            .slice(0, 500)
        : mergeHistoryRecords(incomingList, existingHistory, username);

      const mergedSettings = incomingSettings
        ? { ...(existingSettings || {}), ...incomingSettings, username }
        : existingSettings;

      const payloadToSave = {
        username,
        history: finalHistory,
        settings: mergedSettings,
        lastUpdated: Date.now(),
      };

      fs.writeFileSync(filePath, JSON.stringify(payloadToSave, null, 2), 'utf-8');

      // Synchronize with JSONBin.io and await real status so client always gets accurate result + timestamp
      let jsonBinResult: {
        pushed: boolean;
        skipped: boolean;
        reason?: string;
        lastSyncTime: number | null;
        remoteUpdatedAt?: string | null;
        status: string;
        error?: string | null;
        mergedHistory?: any[];
        mergedSettings?: any;
      } = {
        pushed: false,
        skipped: true,
        lastSyncTime: getJsonBinUserConfig(username).lastSyncTime,
        remoteUpdatedAt: getJsonBinUserConfig(username).remoteUpdatedAt || null,
        status: getJsonBinUserConfig(username).lastStatus,
        error: null,
      };

      try {
        jsonBinResult = await pushToJsonBin(username, payloadToSave, {
          force: Boolean(forcePush),
          replaceExact: Boolean(replaceExact),
        });
        if (jsonBinResult.mergedHistory) {
          payloadToSave.history = jsonBinResult.mergedHistory;
          if (jsonBinResult.mergedSettings) {
            payloadToSave.settings = jsonBinResult.mergedSettings;
          }
          fs.writeFileSync(filePath, JSON.stringify(payloadToSave, null, 2), 'utf-8');
        }
      } catch (err: any) {
        console.warn('[RoadTo2000] JSONBin push warning:', err?.message);
        jsonBinResult = {
          pushed: false,
          skipped: false,
          lastSyncTime: getJsonBinUserConfig(username).lastSyncTime,
          remoteUpdatedAt: getJsonBinUserConfig(username).remoteUpdatedAt || null,
          status: 'error',
          error: err?.message || 'Erreur lors de la sauvegarde JSONBin',
        };
      }

      res.json({
        success: true,
        username,
        history: payloadToSave.history,
        settings: payloadToSave.settings,
        count: payloadToSave.history.length,
        lastUpdated: payloadToSave.lastUpdated,
        jsonBin: jsonBinResult,
      });
    } catch (err: any) {
      console.error('[RoadTo2000] Failed to save user data:', err);
      res.status(500).json({ error: 'Failed to save user data' });
    }
  });

  // 8c. JSONBin.io Cloud Cache Integration (Strictly Isolated Per Account)
  const JSONBIN_CONFIG_FILE = path.resolve(storageDir, 'roadto2000_jsonbin_config.json');
  const DEFAULT_ALPHA_BIN_ID = '6af3559affd5d16053b75b82';
  const DEFAULT_ALPHA_API_KEY = '$2a$10$nOO6WNU996CcWwBht/K8MuDshQsOPktO28uEy.WTBESmEHAsRjcZy';

  interface JsonBinUserConfig {
    binId: string;
    apiKey: string;
    enabled: boolean;
    lastSyncTime: number | null;
    remoteUpdatedAt?: string | null;
    lastStatus: 'synced' | 'pending_keys' | 'error' | 'syncing';
    lastError?: string;
    lastPushedSignature?: string;
    confirmedDayHashes?: Record<string, string>;
    requestsToday: number;
    savedRequests: number;
    lastDayTracked: string;
    lastSkippedReason?: string;
  }

  interface JsonBinMultiUserStore {
    version: 2;
    users: Record<string, JsonBinUserConfig>;
  }

  function createDefaultUserConfig(username: string): JsonBinUserConfig {
    const clean = username.trim().toLowerCase();
    const isAlpha = clean === 'alpharomeo1500';
    const envBinId = isAlpha ? (process.env.JSONBIN_BIN_ID || DEFAULT_ALPHA_BIN_ID).trim() : '';
    const envApiKey = isAlpha ? (process.env.JSONBIN_API_KEY || DEFAULT_ALPHA_API_KEY).trim() : '';
    return {
      binId: envBinId,
      apiKey: envApiKey,
      enabled: true,
      lastSyncTime: null,
      remoteUpdatedAt: null,
      lastStatus: envBinId ? 'synced' : 'pending_keys',
      requestsToday: 0,
      savedRequests: 0,
      lastDayTracked: new Date().toISOString().split('T')[0],
    };
  }

  function loadJsonBinStore(): JsonBinMultiUserStore {
    const store: JsonBinMultiUserStore = {
      version: 2,
      users: {
        alpharomeo1500: createDefaultUserConfig('alpharomeo1500'),
      },
    };

    if (fs.existsSync(JSONBIN_CONFIG_FILE)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(JSONBIN_CONFIG_FILE, 'utf-8'));
        if (parsed && parsed.version === 2 && parsed.users && typeof parsed.users === 'object') {
          for (const [uname, cfg] of Object.entries(parsed.users)) {
            const clean = uname.trim().toLowerCase();
            if (!clean || !cfg || typeof cfg !== 'object') continue;
            const c = cfg as Partial<JsonBinUserConfig>;
            store.users[clean] = {
              ...createDefaultUserConfig(clean),
              ...c,
              binId: (c.binId || (clean === 'alpharomeo1500' ? DEFAULT_ALPHA_BIN_ID : '')).trim(),
              apiKey: (c.apiKey || (clean === 'alpharomeo1500' ? DEFAULT_ALPHA_API_KEY : '')).trim(),
              enabled: c.enabled !== false,
            };
          }
        } else if (parsed && typeof parsed === 'object' && typeof parsed.binId === 'string') {
          // Migrate legacy single-user v1 config into alpharomeo1500 slot
          store.users.alpharomeo1500 = {
            ...createDefaultUserConfig('alpharomeo1500'),
            ...parsed,
            binId: (parsed.binId || DEFAULT_ALPHA_BIN_ID).trim(),
            apiKey: (parsed.apiKey || DEFAULT_ALPHA_API_KEY).trim(),
            enabled: parsed.enabled !== false,
          };
        }
      } catch {}
    }

    return store;
  }

  let jsonBinStore: JsonBinMultiUserStore = loadJsonBinStore();

  function saveJsonBinStoreToDisk() {
    try {
      fs.writeFileSync(JSONBIN_CONFIG_FILE, JSON.stringify(jsonBinStore, null, 2), 'utf-8');
    } catch (err) {
      console.warn('Failed to save jsonbin config file:', err);
    }
  }

  function getJsonBinUserConfig(username: string): JsonBinUserConfig {
    const clean = (username || 'alpharomeo1500').trim().toLowerCase();
    if (!jsonBinStore.users[clean]) {
      jsonBinStore.users[clean] = createDefaultUserConfig(clean);
      saveJsonBinStoreToDisk();
    }
    const cfg = jsonBinStore.users[clean];
    const todayStr = new Date().toISOString().split('T')[0];
    if (cfg.lastDayTracked !== todayStr) {
      cfg.lastDayTracked = todayStr;
      cfg.requestsToday = 0;
    }
    // Always backfill master API key if user has a binId configured without key
    if (cfg.binId && !cfg.apiKey) {
      cfg.apiKey = (process.env.JSONBIN_API_KEY || DEFAULT_ALPHA_API_KEY).trim();
    }
    return cfg;
  }

  function updateJsonBinUserConfig(username: string, patch: Partial<JsonBinUserConfig>): JsonBinUserConfig {
    const clean = (username || 'alpharomeo1500').trim().toLowerCase();
    const current = getJsonBinUserConfig(clean);
    const updated: JsonBinUserConfig = {
      ...current,
      ...patch,
    };
    jsonBinStore.users[clean] = updated;
    saveJsonBinStoreToDisk();
    return updated;
  }

  // Quota Saver: Computes a COMPLETE signature over ALL daily records (including puzzles) AND all settings
  function computeDataSignature(username: string, data: any): string {
    const records = Array.isArray(data.history) ? data.history : [];
    const sorted = [...records].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    const allRecordsSig = sorted
      .map(
        (r: any) =>
          `${r.id || ''}_${r.timestamp}_${r.bullet ?? ''}_${r.blitz ?? ''}_${r.rapid ?? ''}_${r.puzzles ?? ''}_${r.puzzlesConfirmed ? '1' : '0'}_${r.puzzlesUpdatedAt || ''}_${r.bestRating}_${r.bestMode}_${r.source || ''}_${r.note || ''}`
      )
      .join(';');
    const s = data.settings || {};
    const settingsStr = JSON.stringify({
      username: s.username || username,
      startElo: s.startElo,
      targetElo: s.targetElo,
      startDate: s.startDate,
      targetDate: s.targetDate,
      selectedMode: s.selectedMode,
      trajectoryModel: s.trajectoryModel,
      autoSyncMinutes: s.autoSyncMinutes,
      theme: s.theme,
      siteVersion: s.siteVersion,
      siteVersionTitle: s.siteVersionTitle,
      siteVersionCategory: s.siteVersionCategory,
      siteVersionNote: s.siteVersionNote,
      siteVersionChanges: s.siteVersionChanges,
      siteVersionHistory: s.siteVersionHistory,
      siteVersionUpdatedAt: s.siteVersionUpdatedAt,
      notifications: s.notifications,
      customMilestones: s.customMilestones,
    });
    return crypto.createHash('md5').update(`${username}:::${allRecordsSig}:::${settingsStr}`).digest('hex');
  }

  const OFFICIAL_DAILY_RECORDS = [
    {
      timestamp: '2026-11-10T17:24:45.922Z',
      username: 'alpharomeo1500',
      bullet: 1605,
      blitz: 1504,
      rapid: 1300,
      bestRating: 1605,
      bestMode: 'bullet',
      source: 'API Chess.com directe',
      id: 'sync_1794331486338_pfphq',
    },
    {
      timestamp: '2026-11-09T19:40:08.913Z',
      username: 'alpharomeo1500',
      bullet: 1605,
      blitz: 1504,
      rapid: 1300,
      bestRating: 1605,
      bestMode: 'bullet',
      source: 'API Chess.com directe',
      id: 'sync_1794253209385_972kv',
    },
    {
      timestamp: '2026-11-08T18:51:41.620Z',
      username: 'alpharomeo1500',
      bullet: 1533,
      blitz: 1504,
      rapid: 1300,
      bestRating: 1533,
      bestMode: 'bullet',
      source: 'API Chess.com directe',
      id: 'sync_1794163902789_s8f9x',
    },
    {
      timestamp: '2026-11-07T11:52:48.268Z',
      username: 'alpharomeo1500',
      bullet: 1533,
      blitz: 1504,
      rapid: 1278,
      bestRating: 1533,
      bestMode: 'bullet',
      source: 'API Chess.com directe',
      id: 'sync_1794052368563_6nb0h',
    },
    {
      timestamp: '2026-11-06T14:53:53.491Z',
      username: 'alpharomeo1500',
      bullet: 1533,
      blitz: 1504,
      rapid: 1289,
      bestRating: 1533,
      bestMode: 'bullet',
      source: 'API Chess.com directe',
      id: 'sync_1793976833877_wqwqy',
    },
    {
      timestamp: '2026-11-05T17:37:23.531Z',
      username: 'alpharomeo1500',
      bullet: 1533,
      blitz: 1504,
      rapid: 1289,
      bestRating: 1533,
      bestMode: 'bullet',
      source: 'API Chess.com directe',
      id: 'sync_1793900244303_1mipg',
    },
    {
      id: 'sync_1793819905222_fjot6',
      username: 'alpharomeo1500',
      timestamp: '2026-11-04T19:18:20.064Z',
      bullet: 1517,
      blitz: 1504,
      rapid: 1277,
      bestRating: 1517,
      bestMode: 'bullet',
      source: 'Import fichier',
    },
    {
      id: 'sync_1793738071765_ne021',
      username: 'alpharomeo1500',
      timestamp: '2026-11-03T20:34:30.854Z',
      bullet: 1509,
      blitz: 1504,
      rapid: 1289,
      bestRating: 1509,
      bestMode: 'bullet',
      source: 'Import fichier',
    },
    {
      id: 'sync_1793652444978_gh17m',
      username: 'alpharomeo1500',
      timestamp: '2026-11-02T20:47:24.663Z',
      bullet: 1509,
      blitz: 1458,
      rapid: 1289,
      bestRating: 1509,
      bestMode: 'bullet',
      source: 'Import fichier',
    },
  ];

  function getBaseJsonTemplate(username = 'alpharomeo1500') {
    const clean = username.trim().toLowerCase();
    const rawRecords = clean === 'alpharomeo1500' ? OFFICIAL_DAILY_RECORDS : [];

    const records = rawRecords.map((r) => ({
      ...r,
      username: clean,
    }));

    return {
      exportedAt: new Date().toISOString(),
      project: 'Road to 2000 Elo',
      username: clean,
      version: '2.0',
      recordsCount: records.length,
      records,
      history: records,
      player: {
        username: clean,
        targetElo: 2000,
        targetDate: '2027-12-31T23:59:59.000Z',
        startDate: '2026-10-31',
        startRatings: {
          bullet: 1500,
          blitz: 1458,
          rapid: 1289,
        },
        currentRatings: {
          bullet: records[0]?.bullet ?? 1500,
          blitz: records[0]?.blitz ?? 1458,
          rapid: records[0]?.rapid ?? 1289,
        },
        bestMode: records[0]?.bestMode ?? 'bullet',
        bestRating: records[0]?.bestRating ?? 1500,
      },
      settings: {
        username: clean,
        startElo: 1500,
        targetElo: 2000,
        startDate: '2026-10-31',
        targetDate: '2027-12-31',
        selectedMode: 'auto',
        autoSyncMinutes: 15,
        theme: 'dark',
        timezone: 'Europe/Paris',
      },
    };
  }

  async function pushToJsonBin(
    username: string,
    data: any,
    options: { force?: boolean; replaceExact?: boolean } = {}
  ): Promise<{
    pushed: boolean;
    skipped: boolean;
    reason?: string;
    lastSyncTime: number | null;
    remoteUpdatedAt?: string | null;
    status: string;
    error?: string | null;
    mergedHistory?: any[];
    mergedSettings?: any;
    confirmedDayHashes?: Record<string, string>;
  }> {
    const cleanUser = (username || 'alpharomeo1500').trim().toLowerCase();
    const cfg = getJsonBinUserConfig(cleanUser);
    const force = Boolean(options.force);
    const replaceExact = Boolean(options.replaceExact);

    if (JSONBIN_TEMPORARILY_DISABLED) {
      return {
        pushed: false,
        skipped: true,
        reason: 'JSONBin temporairement désactivé (test Firebase — données préservées)',
        lastSyncTime: cfg.lastSyncTime,
        remoteUpdatedAt: cfg.remoteUpdatedAt || null,
        status: 'disabled',
        confirmedDayHashes: cfg.confirmedDayHashes || {},
      };
    }

    if (!cfg.enabled) {
      return {
        pushed: false,
        skipped: true,
        reason: 'Synchronisation JSONBin désactivée pour ce compte',
        lastSyncTime: cfg.lastSyncTime,
        remoteUpdatedAt: cfg.remoteUpdatedAt || null,
        status: cfg.lastStatus,
      };
    }

    if (!cfg.binId) {
      cfg.lastStatus = 'pending_keys';
      saveJsonBinStoreToDisk();
      return {
        pushed: false,
        skipped: true,
        reason: `Bin ID JSONBin non configuré pour @${cleanUser}`,
        lastSyncTime: cfg.lastSyncTime,
        remoteUpdatedAt: cfg.remoteUpdatedAt || null,
        status: 'pending_keys',
      };
    }

    // Quota Optimization: skip ONLY when full data+settings signature AND confirmedDayHashes exist and match
    const initialSig = computeDataSignature(cleanUser, data);
    const hasConfirmedHashes =
      cfg.confirmedDayHashes && Object.keys(cfg.confirmedDayHashes).length >= (Array.isArray(data.history) ? data.history.length : 0);
    if (!force && !replaceExact && hasConfirmedHashes && cfg.lastPushedSignature === initialSig && cfg.lastStatus === 'synced') {
      cfg.savedRequests = (cfg.savedRequests || 0) + 1;
      cfg.lastSkippedReason = 'Données et paramètres strictement identiques : 0 requête consommée';
      cfg.lastStatus = 'synced';
      saveJsonBinStoreToDisk();
      return {
        pushed: false,
        skipped: true,
        reason: cfg.lastSkippedReason,
        lastSyncTime: cfg.lastSyncTime,
        remoteUpdatedAt: cfg.remoteUpdatedAt || null,
        status: 'synced',
        confirmedDayHashes: cfg.confirmedDayHashes || {},
      };
    }

    const previousStatus = cfg.lastStatus;
    try {
      cfg.lastStatus = 'syncing';
      const cleanBinId = cfg.binId.trim();
      const targetUrl = `https://api.jsonbin.io/v3/b/${cleanBinId}`;

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (cfg.apiKey) {
        headers['X-Master-Key'] = cfg.apiKey.trim();
        headers['X-Access-Key'] = cfg.apiKey.trim();
      }

      const rawIncoming = Array.isArray(data.records)
        ? data.records
        : Array.isArray(data.history)
        ? data.history
        : [];

      let finalRecords = rawIncoming.map((r: any) => ({ ...r, username: cleanUser }));
      let finalSettings = data.settings || null;

      // CRITICAL SAFETY GUARD: Merge-Before-PUT!
      // Unless replaceExact is true (explicit user purge/replace), fetch latest remote Bin contents first
      // so we NEVER erase records saved from another device or earlier session!
      if (!replaceExact) {
        try {
          const readHeaders: Record<string, string> = {};
          if (cfg.apiKey) {
            readHeaders['X-Master-Key'] = cfg.apiKey.trim();
            readHeaders['X-Access-Key'] = cfg.apiKey.trim();
          }
          const latestRes = await fetch(`${targetUrl}/latest`, { headers: readHeaders });
          if (latestRes.ok) {
            cfg.requestsToday = (cfg.requestsToday || 0) + 1;
            const latestBody = await latestRes.json();
            const remoteBin = latestBody.record || latestBody;
            const remoteUser = (remoteBin.username || remoteBin.player?.username || cleanUser).trim().toLowerCase();
            if (remoteUser === cleanUser) {
              const remoteRecords = Array.isArray(remoteBin.records)
                ? remoteBin.records
                : Array.isArray(remoteBin.history)
                ? remoteBin.history
                : [];
              if (remoteRecords.length > 0) {
                finalRecords = mergeHistoryRecords(finalRecords, remoteRecords, cleanUser);
              }
              if (!finalSettings && remoteBin.settings) {
                finalSettings = { ...remoteBin.settings, username: cleanUser };
              }
            }
          }
        } catch (readErr: any) {
          console.warn('[RoadTo2000] Pre-PUT JSONBin read check skipped:', readErr?.message);
        }

        // Safety abort: never overwrite a populated remote bin if finalRecords ended up empty unexpectedly
        if (finalRecords.length === 0 && rawIncoming.length === 0 && !data.allowEmptyPush) {
          cfg.lastStatus = previousStatus === 'error' ? 'error' : 'synced';
          saveJsonBinStoreToDisk();
          return {
            pushed: false,
            skipped: true,
            reason: 'Protection anti-écrasement : aucune donnée locale à pousser',
            lastSyncTime: cfg.lastSyncTime,
            remoteUpdatedAt: cfg.remoteUpdatedAt || null,
            status: cfg.lastStatus,
          };
        }
      }

      const finalPayloadData = { history: finalRecords, settings: finalSettings };
      const finalSig = computeDataSignature(cleanUser, finalPayloadData);

      // If merging with remote reveals nothing changed remotely vs local, skip the PUT too
      if (!force && !replaceExact && cfg.lastPushedSignature === finalSig && previousStatus === 'synced') {
        cfg.confirmedDayHashes = buildConfirmedDayHashes(finalRecords, cleanUser);
        cfg.savedRequests = (cfg.savedRequests || 0) + 1;
        cfg.lastSkippedReason = 'Cache JSONBin déjà strictement identique';
        cfg.lastStatus = 'synced';
        saveJsonBinStoreToDisk();
        return {
          pushed: false,
          skipped: true,
          reason: cfg.lastSkippedReason,
          lastSyncTime: cfg.lastSyncTime,
          remoteUpdatedAt: cfg.remoteUpdatedAt || null,
          status: 'synced',
          mergedHistory: finalRecords,
          mergedSettings: finalSettings,
          confirmedDayHashes: cfg.confirmedDayHashes,
        };
      }

      const latest = finalRecords[0] || {};
      const exportedAt = new Date().toISOString();

      const payload = {
        exportedAt,
        project: 'Road to 2000 Elo',
        username: cleanUser,
        version: '2.0',
        recordsCount: finalRecords.length,
        records: finalRecords,
        history: finalRecords,
        player: {
          username: cleanUser,
          targetElo: finalSettings?.targetElo ?? 2000,
          targetDate: finalSettings?.targetDate ?? '2027-12-31T23:59:59.000Z',
          startDate: finalSettings?.startDate ?? '2026-10-31',
          startRatings: {
            bullet: 1500,
            blitz: 1458,
            rapid: 1289,
          },
          currentRatings: {
            bullet: latest.bullet ?? 1500,
            blitz: latest.blitz ?? 1458,
            rapid: latest.rapid ?? 1289,
            ...(typeof latest.puzzles === 'number' ? { puzzles: latest.puzzles } : {}),
          },
          bestMode: latest.bestMode ?? 'bullet',
          bestRating: latest.bestRating ?? (finalSettings?.startElo ?? 1500),
        },
        settings: finalSettings || {
          username: cleanUser,
          startElo: 1500,
          targetElo: 2000,
          startDate: '2026-10-31',
          targetDate: '2027-12-31',
          selectedMode: 'auto',
          autoSyncMinutes: 15,
          theme: 'dark',
          timezone: 'Europe/Paris',
        },
      };

      const res = await fetch(targetUrl, {
        method: 'PUT',
        headers,
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`JSONBin erreur ${res.status}: ${errText.substring(0, 120)}`);
      }

      // Parse echoed remote JSONBin payload to verify what JSONBin actually saved
      const putBody = await res.json().catch(() => null);
      const confirmedRemoteRecords = Array.isArray(putBody?.record?.records)
        ? putBody.record.records
        : Array.isArray(putBody?.record?.history)
        ? putBody.record.history
        : finalRecords;
      const confirmedDayHashes = buildConfirmedDayHashes(confirmedRemoteRecords, cleanUser);

      const nowMs = Date.now();
      cfg.requestsToday = (cfg.requestsToday || 0) + 1;
      cfg.lastSyncTime = nowMs;
      cfg.remoteUpdatedAt = exportedAt;
      cfg.lastPushedSignature = finalSig;
      cfg.confirmedDayHashes = confirmedDayHashes;
      cfg.lastSkippedReason = undefined;
      cfg.lastStatus = 'synced';
      cfg.lastError = undefined;
      saveJsonBinStoreToDisk();

      return {
        pushed: true,
        skipped: false,
        lastSyncTime: nowMs,
        remoteUpdatedAt: exportedAt,
        status: 'synced',
        mergedHistory: finalRecords,
        mergedSettings: finalSettings,
        confirmedDayHashes,
      };
    } catch (err: any) {
      cfg.lastStatus = 'error';
      cfg.lastError = err?.message || 'Erreur de connexion JSONBin';
      saveJsonBinStoreToDisk();
      throw err;
    }
  }

  // Get JSONBin status & base template (per username)
  app.get('/api/jsonbin/status', (req: Request, res: Response) => {
    const username = (String(req.query.username || '') || 'alpharomeo1500').trim().toLowerCase();
    const cfg = getJsonBinUserConfig(username);
    res.json({
      configured: Boolean(cfg.binId),
      binId: cfg.binId || null,
      hasApiKey: Boolean(cfg.apiKey),
      enabled: cfg.enabled,
      disabledForFirebaseTest: JSONBIN_TEMPORARILY_DISABLED,
      lastSyncTime: cfg.lastSyncTime,
      remoteUpdatedAt: cfg.remoteUpdatedAt || null,
      lastStatus: JSONBIN_TEMPORARILY_DISABLED ? 'disabled' : cfg.lastStatus,
      lastError: JSONBIN_TEMPORARILY_DISABLED ? null : cfg.lastError || null,
      confirmedDayHashes: cfg.confirmedDayHashes || {},
      quotaInfo: {
        requestsToday: cfg.requestsToday || 0,
        savedRequests: cfg.savedRequests || 0,
        quotaSaverActive: true,
        lastSkippedReason: JSONBIN_TEMPORARILY_DISABLED
          ? 'JSONBin temporairement en pause (test Firebase — données préservées)'
          : cfg.lastSkippedReason || null,
      },
      template: getBaseJsonTemplate(username),
    });
  });

  // Get Base JSON content directly
  app.get('/api/jsonbin/template', (req: Request, res: Response) => {
    const username = (String(req.query.username || '') || 'alpharomeo1500').trim().toLowerCase();
    res.setHeader('Content-Type', 'application/json');
    res.send(JSON.stringify(getBaseJsonTemplate(username), null, 2));
  });

  // Update JSONBin credentials (Bin ID & API Key) per username
  app.post('/api/jsonbin/config', async (req: Request, res: Response) => {
    try {
      const { binId, apiKey, enabled, username: reqUser } = req.body || {};
      const username = (reqUser || 'alpharomeo1500').trim().toLowerCase();
      const patch: Partial<JsonBinUserConfig> = {};
      if (typeof binId === 'string') patch.binId = binId.trim();
      if (typeof apiKey === 'string' && apiKey.trim()) patch.apiKey = apiKey.trim();
      if (typeof enabled === 'boolean') patch.enabled = enabled;

      const cfg = updateJsonBinUserConfig(username, patch);

      if (JSONBIN_TEMPORARILY_DISABLED) {
        saveJsonBinStoreToDisk();
        res.json({
          success: true,
          username,
          configured: Boolean(cfg.binId),
          binId: cfg.binId || null,
          hasApiKey: Boolean(cfg.apiKey),
          disabledForFirebaseTest: true,
          lastStatus: 'disabled',
          lastError: null,
          lastSyncTime: cfg.lastSyncTime,
          remoteUpdatedAt: cfg.remoteUpdatedAt || null,
        });
        return;
      }

      // Test connection if Bin ID is present
      if (cfg.binId) {
        try {
          const testHeaders: Record<string, string> = {};
          if (cfg.apiKey) {
            testHeaders['X-Master-Key'] = cfg.apiKey;
            testHeaders['X-Access-Key'] = cfg.apiKey;
          }
          const testRes = await fetch(`https://api.jsonbin.io/v3/b/${cfg.binId}/latest`, {
            headers: testHeaders,
          });
          if (testRes.ok) {
            cfg.lastStatus = 'synced';
            cfg.lastError = undefined;
            try {
              const testBody = await testRes.json();
              const rec = testBody.record || testBody;
              if (rec?.exportedAt) cfg.remoteUpdatedAt = rec.exportedAt;
            } catch {}
          } else {
            cfg.lastStatus = 'error';
            cfg.lastError = `Statut ${testRes.status}: Clé ou Bin invalide`;
          }
        } catch (testErr: any) {
          cfg.lastStatus = 'error';
          cfg.lastError = testErr?.message || 'Connexion impossible à jsonbin.io';
        }
      } else {
        cfg.lastStatus = 'pending_keys';
        cfg.lastError = undefined;
      }

      saveJsonBinStoreToDisk();
      res.json({
        success: true,
        username,
        configured: Boolean(cfg.binId),
        binId: cfg.binId || null,
        hasApiKey: Boolean(cfg.apiKey),
        lastStatus: cfg.lastStatus,
        lastError: cfg.lastError || null,
        lastSyncTime: cfg.lastSyncTime,
        remoteUpdatedAt: cfg.remoteUpdatedAt || null,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Config update failed' });
    }
  });

  // Manual or automatic trigger to push current state to JSONBin
  app.post('/api/jsonbin/sync', async (req: Request, res: Response) => {
    try {
      const {
        username: reqUser,
        force,
        replaceExact,
        history: clientHistory,
        settings: clientSettings,
        binId: overrideBinId,
        apiKey: overrideApiKey,
      } = req.body || {};
      const username = (reqUser || 'alpharomeo1500').trim().toLowerCase();

      if (typeof overrideBinId === 'string' && overrideBinId.trim()) {
        updateJsonBinUserConfig(username, {
          binId: overrideBinId.trim(),
          ...(typeof overrideApiKey === 'string' && overrideApiKey.trim()
            ? { apiKey: overrideApiKey.trim() }
            : {}),
        });
      }

      const filePath = getUserDataFilePath(username);
      let serverData: any = { history: [], settings: null };
      if (fs.existsSync(filePath)) {
        try {
          serverData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        } catch {}
      }

      // Merge any incoming client history/settings into serverData before pushing
      const mergedHistory = Array.isArray(clientHistory)
        ? replaceExact
          ? clientHistory
          : mergeHistoryRecords(clientHistory, serverData.history || [], username)
        : serverData.history || [];

      const mergedSettings = clientSettings
        ? { ...(serverData.settings || {}), ...clientSettings, username }
        : serverData.settings;

      const currentData = {
        username,
        history: mergedHistory,
        settings: mergedSettings,
        lastUpdated: Date.now(),
      };
      fs.writeFileSync(filePath, JSON.stringify(currentData, null, 2), 'utf-8');

      const result = await pushToJsonBin(username, currentData, {
        force: Boolean(force),
        replaceExact: Boolean(replaceExact),
      });

      if (result.mergedHistory) {
        currentData.history = result.mergedHistory;
        if (result.mergedSettings) currentData.settings = result.mergedSettings;
        fs.writeFileSync(filePath, JSON.stringify(currentData, null, 2), 'utf-8');
      }

      res.json({
        success: true,
        pushed: result.pushed,
        skipped: result.skipped,
        reason: result.reason || null,
        lastSyncTime: result.lastSyncTime,
        remoteUpdatedAt: result.remoteUpdatedAt || null,
        status: result.status,
        history: currentData.history,
        settings: currentData.settings,
        confirmedDayHashes: result.confirmedDayHashes || getJsonBinUserConfig(username).confirmedDayHashes || {},
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err.message || 'Échec de synchronisation vers JSONBin',
      });
    }
  });

  // Pull latest records from JSONBin and merge into server storage (per username)
  app.post('/api/jsonbin/pull', async (req: Request, res: Response) => {
    try {
      const { username: reqUser, binId: overrideBinId, apiKey: overrideApiKey } = req.body || {};
      const requestedUser = (reqUser || 'alpharomeo1500').trim().toLowerCase();

      if (typeof overrideBinId === 'string' && overrideBinId.trim()) {
        updateJsonBinUserConfig(requestedUser, {
          binId: overrideBinId.trim(),
          ...(typeof overrideApiKey === 'string' && overrideApiKey.trim()
            ? { apiKey: overrideApiKey.trim() }
            : {}),
        });
      }

      if (JSONBIN_TEMPORARILY_DISABLED) {
        res.json({
          success: false,
          disabledForFirebaseTest: true,
          message: 'JSONBin temporairement désactivé pour test Firebase (données préservées).',
        });
        return;
      }

      const cfg = getJsonBinUserConfig(requestedUser);
      if (!cfg.binId) {
        res.status(400).json({ error: `Bin ID non configuré pour @${requestedUser}` });
        return;
      }

      const headers: Record<string, string> = {};
      if (cfg.apiKey) {
        headers['X-Master-Key'] = cfg.apiKey;
        headers['X-Access-Key'] = cfg.apiKey;
      }

      const pullRes = await fetch(`https://api.jsonbin.io/v3/b/${cfg.binId}/latest`, {
        headers,
      });

      if (!pullRes.ok) {
        const errText = await pullRes.text().catch(() => '');
        cfg.lastStatus = 'error';
        cfg.lastError = `Échec lecture JSONBin (${pullRes.status})`;
        saveJsonBinStoreToDisk();
        res.status(pullRes.status).json({ error: `Échec lecture JSONBin (${pullRes.status}): ${errText.substring(0, 80)}` });
        return;
      }

      const body = await pullRes.json();
      const binRecord = body.record || body;
      const incomingHistory = Array.isArray(binRecord.records)
        ? binRecord.records
        : Array.isArray(binRecord.history)
        ? binRecord.history
        : [];
      const username = (binRecord.username || binRecord.player?.username || requestedUser).trim().toLowerCase();

      const filePath = getUserDataFilePath(username);
      let existingHistory: any[] = [];
      let existingSettings: any = null;

      if (fs.existsSync(filePath)) {
        try {
          const raw = fs.readFileSync(filePath, 'utf-8');
          const data = JSON.parse(raw);
          if (Array.isArray(data.history)) existingHistory = data.history;
          if (data.settings) existingSettings = data.settings;
        } catch {}
      }

      // Remote JSONBin entries take precedence for matching days during a pull, while keeping any unsynced local days
      const mergedHistory = mergeHistoryRecords(incomingHistory, existingHistory, username);
      const mergedSettings = binRecord.settings
        ? { ...(existingSettings || {}), ...binRecord.settings, username }
        : existingSettings;

      const nowMs = Date.now();
      const updatedPayload = {
        username,
        history: mergedHistory,
        settings: mergedSettings,
        lastUpdated: nowMs,
      };

      fs.writeFileSync(filePath, JSON.stringify(updatedPayload, null, 2), 'utf-8');

      // Strictly confirm ONLY records truly present on remote JSONBin!
      const confirmedRemoteDayHashes = buildConfirmedDayHashes(incomingHistory, username);

      cfg.requestsToday = (cfg.requestsToday || 0) + 1;
      cfg.lastSyncTime = nowMs;
      cfg.remoteUpdatedAt = typeof binRecord.exportedAt === 'string' ? binRecord.exportedAt : new Date(nowMs).toISOString();
      cfg.lastStatus = 'synced';
      cfg.lastError = undefined;
      cfg.confirmedDayHashes = confirmedRemoteDayHashes;
      cfg.lastPushedSignature = computeDataSignature(username, { history: incomingHistory, settings: binRecord.settings || updatedPayload.settings });
      saveJsonBinStoreToDisk();

      res.json({
        success: true,
        history: updatedPayload.history,
        settings: updatedPayload.settings,
        count: updatedPayload.history.length,
        lastSyncTime: cfg.lastSyncTime,
        remoteUpdatedAt: cfg.remoteUpdatedAt,
        confirmedDayHashes: confirmedRemoteDayHashes,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Erreur lors du pull JSONBin' });
    }
  });

  // 8d. Global Accounts Registry JSONBin Config & Sync Persistence
  const ACCOUNTS_REGISTRY_CONFIG_FILE = path.resolve(storageDir, 'roadto2000_accounts_registry_config.json');
  const ACCOUNTS_REGISTRY_DATA_FILE = path.resolve(storageDir, 'roadto2000_accounts_registry_data.json');
  const DEFAULT_REG_BIN_ID = '6af9f1d7ffd5d16053c38f30';
  const DEFAULT_REG_API_KEY = '$2a$10$nOO6WNU996CcWwBht/K8MuDshQsOPktO28uEy.WTBESmEHAsRjcZy';

  app.get('/api/accounts-registry/config', (_req: Request, res: Response) => {
    let current: Record<string, any> = {};
    if (fs.existsSync(ACCOUNTS_REGISTRY_CONFIG_FILE)) {
      try {
        current = JSON.parse(fs.readFileSync(ACCOUNTS_REGISTRY_CONFIG_FILE, 'utf-8'));
      } catch {}
    }
    const binId = current.binId || DEFAULT_REG_BIN_ID;
    res.json({
      success: true,
      configured: Boolean(binId),
      binId,
      hasApiKey: Boolean(current.apiKey || DEFAULT_REG_API_KEY),
    });
  });

  app.post('/api/accounts-registry/config', (req: Request, res: Response) => {
    try {
      const { binId, apiKey, enabled } = req.body || {};
      let current: Record<string, any> = {};
      if (fs.existsSync(ACCOUNTS_REGISTRY_CONFIG_FILE)) {
        try {
          current = JSON.parse(fs.readFileSync(ACCOUNTS_REGISTRY_CONFIG_FILE, 'utf-8'));
        } catch {}
      }
      const updated = {
        ...current,
        ...(typeof binId === 'string' && binId.trim() ? { binId: binId.trim() } : { binId: current.binId || DEFAULT_REG_BIN_ID }),
        ...(typeof apiKey === 'string' && apiKey.trim() ? { apiKey: apiKey.trim() } : { apiKey: current.apiKey || DEFAULT_REG_API_KEY }),
        ...(typeof enabled === 'boolean' ? { enabled } : {}),
        updatedAt: Date.now(),
      };
      fs.writeFileSync(ACCOUNTS_REGISTRY_CONFIG_FILE, JSON.stringify(updated, null, 2), 'utf-8');
      res.json({ success: true, configured: Boolean(updated.binId) });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save accounts registry config' });
    }
  });

  app.post('/api/accounts-registry/sync', (req: Request, res: Response) => {
    try {
      const payload = req.body || {};
      fs.writeFileSync(ACCOUNTS_REGISTRY_DATA_FILE, JSON.stringify(payload, null, 2), 'utf-8');
      res.json({ success: true, accountsCount: Array.isArray(payload.accounts) ? payload.accounts.length : 0 });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save accounts registry payload' });
    }
  });

  // 8e. Site Activity & Maintenance/Pause Control Persistence (Disk + Global JSONBin Cloud Sync)
  const SITE_ACTIVITY_FILE = path.resolve(storageDir, 'roadto2000_site_activity.json');
  let lastCloudActivityPullAt = 0;
  let lastCloudActivitySynced = false;

  function getRegistryBinCreds() {
    let binId = DEFAULT_REG_BIN_ID;
    let apiKey = DEFAULT_REG_API_KEY;
    if (fs.existsSync(ACCOUNTS_REGISTRY_CONFIG_FILE)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(ACCOUNTS_REGISTRY_CONFIG_FILE, 'utf-8'));
        if (typeof parsed?.binId === 'string' && parsed.binId.trim()) binId = parsed.binId.trim();
        if (typeof parsed?.apiKey === 'string' && parsed.apiKey.trim()) apiKey = parsed.apiKey.trim();
      } catch {}
    }
    return { binId, apiKey };
  }

  function getDefaultSiteActivityServer() {
    return {
      enabled: false,
      mode: 'maintenance',
      customTitle: 'Maintenance technique en cours',
      customMessage: 'Une opération de maintenance est en cours pour sécuriser et optimiser vos données.',
      upcomingVersion: '',
      extendedDetails: '',
      scheduleType: 'immediate',
      countdownMinutes: 5,
      pauseAtTimestamp: null,
      resumeType: 'manual',
      resumeDurationMinutes: 30,
      resumeAtTimestamp: null,
      autoResume: false,
      showCountdownBanner: true,
      devices: {
        all: true,
        desktop: true,
        mobile: true,
        tablet: true,
      },
      iframePolicy: 'block_all',
      ipPolicy: {
        mode: 'all',
        ips: [],
        exemptTrustedAdminIps: true,
      },
      allowAdminBypass: true,
      revision: 0,
      updatedAt: 0,
      updatedBy: 'alpharomeo1500',
    };
  }

  function normalizeSiteActivityServer(raw: any) {
    const def = getDefaultSiteActivityServer();
    if (!raw || typeof raw !== 'object') return def;
    return {
      ...def,
      ...raw,
      customTitle: typeof raw.customTitle === 'string' ? raw.customTitle.slice(0, 120) : def.customTitle,
      customMessage: typeof raw.customMessage === 'string' ? raw.customMessage.slice(0, 2000) : def.customMessage,
      upcomingVersion: typeof raw.upcomingVersion === 'string' ? raw.upcomingVersion.trim().replace(/^v+/i, '').slice(0, 32) : '',
      extendedDetails: typeof raw.extendedDetails === 'string' ? raw.extendedDetails.slice(0, 2500) : '',
      devices: {
        ...def.devices,
        ...(raw.devices || {}),
      },
      ipPolicy: {
        ...def.ipPolicy,
        ...(raw.ipPolicy || {}),
        ips: Array.isArray(raw.ipPolicy?.ips) ? raw.ipPolicy.ips : def.ipPolicy.ips,
      },
      revision: typeof raw.revision === 'number' && Number.isFinite(raw.revision) ? raw.revision : 0,
      updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
    };
  }

  function isNewerSiteActivity(a: any, b: any): boolean {
    if ((a?.revision || 0) !== (b?.revision || 0)) {
      return (a?.revision || 0) > (b?.revision || 0);
    }
    return (a?.updatedAt || 0) > (b?.updatedAt || 0);
  }

  function loadSiteActivityServer() {
    const def = getDefaultSiteActivityServer();
    if (fs.existsSync(SITE_ACTIVITY_FILE)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(SITE_ACTIVITY_FILE, 'utf-8'));
        const merged = normalizeSiteActivityServer(parsed);
        if (
          merged.enabled &&
          merged.autoResume &&
          typeof merged.resumeAtTimestamp === 'number' &&
          merged.resumeAtTimestamp > 0 &&
          Date.now() >= merged.resumeAtTimestamp
        ) {
          merged.enabled = false;
          merged.revision = (merged.revision || 0) + 1;
          merged.updatedAt = Date.now();
          fs.writeFileSync(SITE_ACTIVITY_FILE, JSON.stringify(merged, null, 2), 'utf-8');
        }
        return merged;
      } catch {}
    }
    return def;
  }

  async function pullSiteActivityFromCloud(force = false) {
    const localCfg = loadSiteActivityServer();
    if (JSONBIN_TEMPORARILY_DISABLED) {
      return { config: localCfg, cloudSynced: true };
    }

    const now = Date.now();
    if (!force && now - lastCloudActivityPullAt < 5000) {
      return { config: loadSiteActivityServer(), cloudSynced: lastCloudActivitySynced };
    }

    const { binId, apiKey } = getRegistryBinCreds();
    if (!binId) return { config: localCfg, cloudSynced: false };

    try {
      const headers: Record<string, string> = {};
      if (apiKey) {
        headers['X-Master-Key'] = apiKey;
        headers['X-Access-Key'] = apiKey;
      }
      const res = await fetch(`https://api.jsonbin.io/v3/b/${binId}/latest`, { headers });
      if (res.ok) {
        lastCloudActivityPullAt = Date.now();
        lastCloudActivitySynced = true;
        const body = await res.json();
        const remoteRecord = body?.record || body;
        if (remoteRecord?.siteActivity && typeof remoteRecord.siteActivity === 'object') {
          const remoteCfg = normalizeSiteActivityServer(remoteRecord.siteActivity);

          // Auto-resume expired remote config cleanly AND push enabled=false back to JSONBin
          let expiredRemoteReset = false;
          if (
            remoteCfg.enabled &&
            remoteCfg.autoResume &&
            typeof remoteCfg.resumeAtTimestamp === 'number' &&
            remoteCfg.resumeAtTimestamp > 0 &&
            Date.now() >= remoteCfg.resumeAtTimestamp
          ) {
            remoteCfg.enabled = false;
            remoteCfg.revision = Math.max(remoteCfg.revision || 0, localCfg.revision || 0) + 1;
            remoteCfg.updatedAt = Date.now();
            expiredRemoteReset = true;
          }

          if (expiredRemoteReset) {
            fs.writeFileSync(SITE_ACTIVITY_FILE, JSON.stringify(remoteCfg, null, 2), 'utf-8');
            await pushSiteActivityToCloud(remoteCfg);
            return { config: remoteCfg, cloudSynced: true };
          }

          if (isNewerSiteActivity(remoteCfg, localCfg)) {
            fs.writeFileSync(SITE_ACTIVITY_FILE, JSON.stringify(remoteCfg, null, 2), 'utf-8');
            return { config: remoteCfg, cloudSynced: true };
          }
          if (isNewerSiteActivity(localCfg, remoteCfg) && localCfg.updatedAt > 0) {
            // Local change is strictly newer (e.g. saved right before), sync it back to cloud
            await pushSiteActivityToCloud(localCfg);
            return { config: localCfg, cloudSynced: true };
          }
          return { config: localCfg.updatedAt >= remoteCfg.updatedAt ? localCfg : remoteCfg, cloudSynced: true };
        }
        return { config: localCfg, cloudSynced: true };
      }
    } catch (err: any) {
      console.warn('[RoadTo2000] Cloud SiteActivity pull warning:', err?.message);
    }
    return { config: localCfg, cloudSynced: lastCloudActivitySynced };
  }

  async function pushSiteActivityToCloud(config: any): Promise<{ cloudSynced: boolean; cloudError?: string }> {
    if (JSONBIN_TEMPORARILY_DISABLED) {
      return { cloudSynced: true };
    }

    const { binId, apiKey } = getRegistryBinCreds();
    if (!binId) return { cloudSynced: false, cloudError: 'Bin ID absent' };

    try {
      const readHeaders: Record<string, string> = {};
      if (apiKey) {
        readHeaders['X-Master-Key'] = apiKey;
        readHeaders['X-Access-Key'] = apiKey;
      }

      // CRITICAL: Merge-Before-PUT so we NEVER overwrite accounts or existing fields in 6af9f1d7ffd5d16053c38f30!
      let remoteRecord: Record<string, any> = {};
      const latestRes = await fetch(`https://api.jsonbin.io/v3/b/${binId}/latest`, { headers: readHeaders });
      if (latestRes.ok) {
        const latestBody = await latestRes.json();
        if (latestBody && typeof latestBody === 'object') {
          remoteRecord = latestBody.record || latestBody;
        }
      }

      const mergedPayload = {
        ...remoteRecord,
        siteActivity: config,
      };

      const putHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        ...readHeaders,
      };
      const putRes = await fetch(`https://api.jsonbin.io/v3/b/${binId}`, {
        method: 'PUT',
        headers: putHeaders,
        body: JSON.stringify(mergedPayload),
      });

      if (!putRes.ok) {
        const errText = await putRes.text().catch(() => '');
        lastCloudActivitySynced = false;
        return { cloudSynced: false, cloudError: `JSONBin HTTP ${putRes.status}: ${errText.slice(0, 80)}` };
      }

      lastCloudActivityPullAt = Date.now();
      lastCloudActivitySynced = true;
      return { cloudSynced: true };
    } catch (err: any) {
      lastCloudActivitySynced = false;
      return { cloudSynced: false, cloudError: err?.message || 'Erreur réseau JSONBin' };
    }
  }

  app.get('/api/site-activity', async (req: Request, res: Response) => {
    const force = req.query.force === '1' || req.query.force === 'true';
    const { config, cloudSynced } = await pullSiteActivityFromCloud(force);
    res.json({
      success: true,
      config,
      cloudSynced,
      clientIp: extractClientIp(req),
      serverTime: Date.now(),
    });
  });

  app.post('/api/site-activity', async (req: Request, res: Response) => {
    try {
      const current = loadSiteActivityServer();
      const incoming = req.body && typeof req.body === 'object' ? req.body : {};
      const next = normalizeSiteActivityServer({
        ...current,
        ...incoming,
        revision: Math.max(current.revision || 0, typeof incoming.revision === 'number' ? incoming.revision : 0) + 1,
        updatedAt: Date.now(),
      });

      fs.writeFileSync(SITE_ACTIVITY_FILE, JSON.stringify(next, null, 2), 'utf-8');
      const cloudRes = await pushSiteActivityToCloud(next);

      res.json({
        success: true,
        config: next,
        cloudSynced: cloudRes.cloudSynced,
        cloudError: cloudRes.cloudError || null,
        serverTime: Date.now(),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to save site activity config' });
    }
  });

  // 8f. Real-time Visitor Tracking, Online Presence & Blocking API
  const VISITORS_FILE = path.resolve(storageDir, 'roadto2000_visitors.json');
  const ONLINE_TTL_MS = 45 * 1000;

  interface StoredVisitor {
    visitorId: string;
    ip: string;
    ipHistory: string[];
    deviceType: 'desktop' | 'mobile' | 'tablet';
    browser: string;
    os: string;
    screen: string;
    currentTab: string;
    username: string;
    isGoogleAuth: boolean;
    googleUid?: string;
    googleEmail?: string;
    googleDisplayName?: string;
    googlePhotoUrl?: string;
    isAdminActive: boolean;
    firstSeen: number;
    lastSeen: number;
    connectionCount: number;
    isOnline?: boolean;
    blocked: boolean;
    blockedAt: number | null;
    blockReason: string | null;
    userAgent: string;
  }

  interface VisitorStore {
    visitors: Record<string, StoredVisitor>;
    blockedIps: Record<string, { reason: string | null; blockedAt: number }>;
  }

  function loadVisitorStore(): VisitorStore {
    try {
      if (fs.existsSync(VISITORS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(VISITORS_FILE, 'utf-8'));
        return {
          visitors: parsed?.visitors && typeof parsed.visitors === 'object' ? parsed.visitors : {},
          blockedIps: parsed?.blockedIps && typeof parsed.blockedIps === 'object' ? parsed.blockedIps : {},
        };
      }
    } catch {}
    return { visitors: {}, blockedIps: {} };
  }

  const visitorStore: VisitorStore = loadVisitorStore();

  let visitorSaveTimer: ReturnType<typeof setTimeout> | null = null;
  function saveVisitorStore(immediate = false) {
    if (immediate) {
      if (visitorSaveTimer) {
        clearTimeout(visitorSaveTimer);
        visitorSaveTimer = null;
      }
      try {
        fs.writeFileSync(VISITORS_FILE, JSON.stringify(visitorStore, null, 2), 'utf-8');
      } catch (err) {
        console.warn('[RoadTo2000] Failed to save visitor store:', err);
      }
      return;
    }
    if (visitorSaveTimer) return;
    visitorSaveTimer = setTimeout(() => {
      visitorSaveTimer = null;
      try {
        fs.writeFileSync(VISITORS_FILE, JSON.stringify(visitorStore, null, 2), 'utf-8');
      } catch {}
    }, 1000);
  }

  function sanitizeVisitorText(val: unknown, maxLen = 80): string {
    if (typeof val !== 'string') return '';
    return val.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
  }

  function isValidVisitorId(id: unknown): id is string {
    return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(id.trim());
  }

  app.post('/api/visitors/heartbeat', (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawId = typeof body.visitorId === 'string' ? body.visitorId.trim() : '';
    if (!isValidVisitorId(rawId)) {
      res.status(400).json({ error: 'visitorId invalide' });
      return;
    }

    const now = Date.now();
    const ip = extractClientIp(req) || 'Inconnue';
    const isVerifiedAdmin = verifyAdminToken(req);
    const deviceRaw = body.deviceType;
    const deviceType: 'desktop' | 'mobile' | 'tablet' =
      deviceRaw === 'mobile' || deviceRaw === 'tablet' ? deviceRaw : 'desktop';
    const browser = sanitizeVisitorText(body.browser, 40) || 'Navigateur';
    const osName = sanitizeVisitorText(body.os, 40) || 'Inconnu';
    const screen = sanitizeVisitorText(body.screen, 24) || '';
    const currentTab = sanitizeVisitorText(body.currentTab, 32) || 'dashboard';
    const username = sanitizeVisitorText(body.username, 40).toLowerCase() || 'visiteur';
    const isGoogleAuth = Boolean(body.isGoogleAuth);
    const googleUid = sanitizeVisitorText(body.googleUid, 128);
    const googleEmail = sanitizeVisitorText(body.googleEmail, 160);
    const googleDisplayName = sanitizeVisitorText(body.googleDisplayName, 80);
    const googlePhotoUrl = sanitizeVisitorText(body.googlePhotoUrl, 300);
    const userAgent = sanitizeVisitorText(req.headers['user-agent'], 200);

    const existing = visitorStore.visitors[rawId];
    let updated: StoredVisitor;
    if (!existing) {
      updated = {
        visitorId: rawId,
        ip,
        ipHistory: ip && ip !== 'Inconnue' ? [ip] : [],
        deviceType,
        browser,
        os: osName,
        screen,
        currentTab,
        username,
        isGoogleAuth,
        ...(googleUid ? { googleUid } : {}),
        ...(googleEmail ? { googleEmail } : {}),
        ...(googleDisplayName ? { googleDisplayName } : {}),
        ...(googlePhotoUrl ? { googlePhotoUrl } : {}),
        isAdminActive: isVerifiedAdmin,
        firstSeen: now,
        lastSeen: now,
        connectionCount: 1,
        isOnline: true,
        blocked: false,
        blockedAt: null,
        blockReason: null,
        userAgent,
      };
    } else {
      const returnedAfterOffline = now - existing.lastSeen > 5 * 60 * 1000;
      const ipSet = new Set(existing.ipHistory || []);
      if (ip && ip !== 'Inconnue') ipSet.add(ip);
      const nextIpHistory = Array.from(ipSet).slice(-5);

      updated = {
        ...existing,
        ip,
        ipHistory: nextIpHistory,
        deviceType,
        browser,
        os: osName,
        screen,
        currentTab,
        username,
        isGoogleAuth,
        ...(googleUid ? { googleUid } : {}),
        ...(googleEmail ? { googleEmail } : {}),
        ...(googleDisplayName ? { googleDisplayName } : {}),
        ...(googlePhotoUrl ? { googlePhotoUrl } : {}),
        isAdminActive: isVerifiedAdmin,
        lastSeen: now,
        connectionCount: existing.connectionCount + (returnedAfterOffline ? 1 : 0),
        isOnline: true,
        userAgent,
      };
    }

    visitorStore.visitors[rawId] = updated;
    saveVisitorStore(false);

    const ipBlockEntry = ip && ip !== 'Inconnue' ? visitorStore.blockedIps[ip] : undefined;
    const isBlocked = !isVerifiedAdmin && (Boolean(updated.blocked) || Boolean(ipBlockEntry));
    const blockReason = isBlocked
      ? updated.blockReason || ipBlockEntry?.reason || 'Accès restreint par l’administrateur.'
      : null;

    res.json({
      ok: true,
      isOnline: true,
      blocked: isBlocked,
      blockReason,
      ip,
      ipPrefix: formatIpPrefix(ip),
      serverTime: now,
    });
  });

  app.post('/api/visitors/offline', (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawId = typeof body.visitorId === 'string' ? body.visitorId.trim() : '';
    if (!isValidVisitorId(rawId)) {
      res.status(400).json({ error: 'visitorId invalide' });
      return;
    }

    const existing = visitorStore.visitors[rawId];
    if (existing) {
      existing.isOnline = false;
      existing.lastSeen = Date.now();
      saveVisitorStore(false);
    }

    res.json({ ok: true, isOnline: false });
  });

  app.get('/api/visitors', (req: Request, res: Response) => {
    if (!verifyAdminToken(req)) {
      res.status(401).json({ error: 'Authentification Administrateur A2F requise' });
      return;
    }

    const now = Date.now();
    const list = Object.values(visitorStore.visitors)
      .map((v) => {
        const ipBlockEntry = v.ip ? visitorStore.blockedIps[v.ip] : undefined;
        const effectiveBlocked = Boolean(v.blocked || ipBlockEntry);
        const isOnline = v.isOnline !== false && now - v.lastSeen <= ONLINE_TTL_MS;
        return {
          ...v,
          isOnline,
          blocked: effectiveBlocked,
          blockedByIp: Boolean(ipBlockEntry),
          blockReason: v.blockReason || ipBlockEntry?.reason || null,
        };
      })
      .sort((a, b) => {
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        return b.lastSeen - a.lastSeen;
      });

    res.json({
      success: true,
      visitors: list,
      onlineCount: list.filter((v) => v.isOnline).length,
      totalCount: list.length,
      blockedCount: list.filter((v) => v.blocked).length,
      serverTime: now,
    });
  });

  app.post('/api/visitors/block', (req: Request, res: Response) => {
    if (!verifyAdminToken(req)) {
      res.status(401).json({ error: 'Authentification Administrateur A2F requise' });
      return;
    }

    const { visitorId, blockIp = false, reason, currentAdminVisitorId } = req.body || {};
    if (!isValidVisitorId(visitorId)) {
      res.status(400).json({ error: 'visitorId invalide' });
      return;
    }

    const target = visitorStore.visitors[visitorId.trim()];
    if (!target) {
      res.status(404).json({ error: 'Visiteur introuvable' });
      return;
    }

    if (
      (typeof currentAdminVisitorId === 'string' && currentAdminVisitorId.trim() === target.visitorId) ||
      target.isAdminActive
    ) {
      res.status(400).json({ error: 'Impossible de bloquer une session Administrateur A2F active.' });
      return;
    }

    const cleanReason =
      sanitizeVisitorText(reason, 160) || 'Accès bloqué manuellement par l’administrateur.';
    const now = Date.now();

    target.blocked = true;
    target.blockedAt = now;
    target.blockReason = cleanReason;

    if (blockIp && target.ip && target.ip !== 'Inconnue') {
      visitorStore.blockedIps[target.ip] = {
        reason: cleanReason,
        blockedAt: now,
      };
    }

    saveVisitorStore(true);
    res.json({
      success: true,
      visitor: {
        ...target,
        isOnline: now - target.lastSeen <= ONLINE_TTL_MS,
      },
    });
  });

  app.post('/api/visitors/unblock', (req: Request, res: Response) => {
    if (!verifyAdminToken(req)) {
      res.status(401).json({ error: 'Authentification Administrateur A2F requise' });
      return;
    }

    const { visitorId, unblockIp = true } = req.body || {};
    if (!isValidVisitorId(visitorId)) {
      res.status(400).json({ error: 'visitorId invalide' });
      return;
    }

    const target = visitorStore.visitors[visitorId.trim()];
    if (!target) {
      res.status(404).json({ error: 'Visiteur introuvable' });
      return;
    }

    target.blocked = false;
    target.blockedAt = null;
    target.blockReason = null;

    if (unblockIp && target.ip && visitorStore.blockedIps[target.ip]) {
      delete visitorStore.blockedIps[target.ip];
    }

    saveVisitorStore(true);
    res.json({
      success: true,
      visitor: {
        ...target,
        isOnline: Date.now() - target.lastSeen <= ONLINE_TTL_MS,
      },
    });
  });

  app.delete('/api/visitors/:visitorId', (req: Request, res: Response) => {
    if (!verifyAdminToken(req)) {
      res.status(401).json({ error: 'Authentification Administrateur A2F requise' });
      return;
    }

    const rawId = (req.params.visitorId || '').trim();
    if (!isValidVisitorId(rawId)) {
      res.status(400).json({ error: 'visitorId invalide' });
      return;
    }

    const target = visitorStore.visitors[rawId];
    if (!target) {
      res.status(404).json({ error: 'Visiteur introuvable' });
      return;
    }

    if (target.ip && visitorStore.blockedIps[target.ip]) {
      delete visitorStore.blockedIps[target.ip];
    }
    delete visitorStore.visitors[rawId];
    saveVisitorStore(true);
    res.json({ success: true });
  });

  // 9. Chess.com API proxy route
  app.get('/api/chess-proxy/*', async (req: Request, res: Response) => {
    try {
      const subpath = req.url.replace(/^\/api\/chess-proxy/, '');
      const targetUrl = `https://api.chess.com/pub${subpath}`;
      const chessRes = await fetch(targetUrl, {
        headers: {
          'User-Agent': 'RoadTo2000EloApp (contact: contact@roadto2000.app)',
          'Accept': 'application/json',
        },
      });

      const data = await chessRes.text();
      res
        .status(chessRes.status)
        .setHeader('Content-Type', chessRes.headers.get('content-type') || 'application/json')
        .send(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Chess proxy error' });
    }
  });

  // 9. Vite Dev Middleware / Production Static Server
  const hmrDisabled =
    process.env.DISABLE_HMR === 'true' ||
    Boolean(process.env.CONTROL_PLANE_PORT || process.env.NGINX_PORT);
  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        ...(hmrDisabled ? { ws: false } : {}),
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`[RoadTo2000] Full-Stack server running at http://${HOST}:${PORT}`);
  });
  httpServer.on('error', (err) => {
    console.error(`[RoadTo2000] HTTP server error on ${HOST}:${PORT}:`, err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('[RoadTo2000] Server failed to start:', err);
  process.exit(1);
});
