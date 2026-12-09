/*---------------------------------------------------------------------------------------------
 *  GXD license client for paid GXD extensions (level 1 check, "GXD One only" policy).
 *
 *  The extension verifies its own license token, independently of GXD One's own gate:
 *    - the token comes from GXD One (command gxd.license.getToken); no command = not GXD One = refuse;
 *    - Ed25519 signature checked with the public key embedded below (same key as GXD One);
 *    - payload.extensions must contain this extension id;
 *    - payload.machine must equal the machine id computed HERE (sha256("gxd-one|" + MachineGuid)),
 *      never one handed over by the host, so a token copied to another machine fails;
 *    - payload.exp (offline grace) must not be over; GXD One refreshes it when asked for the token.
 *
 *  This stops copying the installed extension folder to VS Code or to another PC. It does not stop
 *  someone who edits the extension's JavaScript: keep valuable work on the server (level 3).
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { createHash, createPublicKey, KeyObject, verify as cryptoVerify } from 'crypto';
import { execFile } from 'child_process';

/** Same keys as GXD One (src/vs/platform/gxdLicense/node/gxdLicenseToken.ts). Add new ones, never drop old ones early. */
export const GXD_LICENSE_PUBLIC_KEYS: ReadonlyArray<{ readonly kid?: string; readonly key: string }> = [
	{ kid: '29e88b0a47529371', key: '5rat0moJM03dNIyGlxejXOfCPysyCKAkuyUJId0iCNE=' },
];

const GET_TOKEN_COMMAND = 'gxd.license.getToken';
const ACTIVATE_COMMAND = 'gxd.license.activate';
const MACHINE_SALT = 'gxd-one|';
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const CACHE_MS = 10 * 60 * 1000;

export type GxdLicenseFailure = 'notGxdOne' | 'noLicense' | 'invalid' | 'otherMachine' | 'otherExtension' | 'expired' | 'noMachineId';

export interface IGxdLicenseCheck {
	readonly ok: boolean;
	readonly reason?: GxdLicenseFailure;
	/** Vietnamese message for the user when !ok. */
	readonly message?: string;
	/** Unix seconds: end of the license (null = no end) when ok. */
	readonly licenseExp?: number | null;
}

// --- pure part (no vscode), unit tested ---------------------------------------------------------

export interface IGxdVerifyInput {
	readonly token: string;
	readonly extensionId: string;
	readonly machine: string;
	readonly nowMs?: number;
	readonly keys?: ReadonlyArray<{ readonly kid?: string; readonly key: string }>;
}

export type GxdVerifyResult =
	| { readonly ok: true; readonly licenseExp: number | null }
	| { readonly ok: false; readonly reason: 'invalid' | 'otherMachine' | 'otherExtension' | 'expired' };

function toPublicKey(base64: string): KeyObject | undefined {
	try {
		const raw = Buffer.from(base64, 'base64');
		return raw.length === 32 ? createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: 'der', type: 'spki' }) : undefined;
	} catch {
		return undefined;
	}
}

/** Verifies a GXD license token for this extension on this machine (gxd-one-api.md section 6.6). */
export function verifyGxdExtensionToken(input: IGxdVerifyInput): GxdVerifyResult {
	const keys = input.keys ?? GXD_LICENSE_PUBLIC_KEYS;
	const [h, p, s] = (input.token || '').split('.');
	if (!h || !p || !s || keys.length === 0) {
		return { ok: false, reason: 'invalid' };
	}
	let header: { alg?: unknown; typ?: unknown; kid?: unknown };
	let payload: { machine?: unknown; extensions?: unknown; exp?: unknown; license_exp?: unknown };
	try {
		header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
		payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
	} catch {
		return { ok: false, reason: 'invalid' };
	}
	if (header.alg !== 'EdDSA' || header.typ !== 'GXD-LICENSE') {
		return { ok: false, reason: 'invalid' };
	}
	const signed = Buffer.from(`${h}.${p}`);
	const signature = Buffer.from(s, 'base64url');
	const candidates = typeof header.kid === 'string' ? keys.filter(k => !k.kid || k.kid === header.kid) : keys;
	const signatureOk = candidates.some(k => {
		const key = toPublicKey(k.key);
		try {
			return !!key && cryptoVerify(null, signed, key, signature);
		} catch {
			return false;
		}
	});
	if (!signatureOk || typeof payload.exp !== 'number') {
		return { ok: false, reason: 'invalid' };
	}
	const id = input.extensionId.toLowerCase();
	if (!Array.isArray(payload.extensions) || !payload.extensions.some(e => typeof e === 'string' && e.toLowerCase() === id)) {
		return { ok: false, reason: 'otherExtension' };
	}
	if (payload.machine !== input.machine) {
		return { ok: false, reason: 'otherMachine' };
	}
	if ((input.nowMs ?? Date.now()) / 1000 >= payload.exp) {
		return { ok: false, reason: 'expired' };
	}
	return { ok: true, licenseExp: typeof payload.license_exp === 'number' ? payload.license_exp : null };
}

/** Machine id exactly as GXD One computes it: sha256("gxd-one|" + guid.trim().toLowerCase()), 32 hex, upper case. */
export function hashGxdMachine(machineGuid: string): string {
	return createHash('sha256').update(MACHINE_SALT + machineGuid.trim().toLowerCase()).digest('hex').substring(0, 32).toUpperCase();
}

/** Parses the output of `reg query HKLM\SOFTWARE\Microsoft\Cryptography /v MachineGuid`. */
export function parseMachineGuid(regOutput: string): string | undefined {
	const match = /MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]{8,})/.exec(regOutput);
	return match?.[1];
}

// --- vscode part ---------------------------------------------------------------------------------

function readMachineGuid(): Promise<string | undefined> {
	if (process.platform !== 'win32') {
		return Promise.resolve(undefined);
	}
	return new Promise(resolve => {
		execFile('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid', '/reg:64'], { windowsHide: true, timeout: 10000 },
			(error, stdout) => resolve(error ? undefined : parseMachineGuid(String(stdout))));
	});
}

export interface IGxdLicenseGateOptions {
	/** publisher.name, exactly as in the CRM product (e.g. "gxd-local.gxd-pdf-preflight"). */
	readonly extensionId: string;
	/** Name shown to the user (e.g. "GXD PDF"). */
	readonly productName: string;
}

export interface IGxdLicenseGate {
	/** Checks the license (cached 10 minutes while ok). */
	check(force?: boolean): Promise<IGxdLicenseCheck>;
	/** Shows the blocked page in a webview, with an "enter license" button inside GXD One; calls onLicensed after a successful activation. */
	renderBlocked(webview: vscode.Webview, check: IGxdLicenseCheck, onLicensed: () => unknown): vscode.Disposable;
	/** Asks GXD One for the key (its own key dialog). True when the extension is licensed afterwards. */
	activate(): Promise<boolean>;
}

export function createGxdLicenseGate(options: IGxdLicenseGateOptions): IGxdLicenseGate {
	let machinePromise: Promise<string | undefined> | undefined;
	let lastOk: { at: number; check: IGxdLicenseCheck } | undefined;
	const name = options.productName;

	const fail = (reason: GxdLicenseFailure): IGxdLicenseCheck => {
		const messages: Record<GxdLicenseFailure, string> = {
			notGxdOne: `${name} chỉ chạy trong phần mềm GXD One.`,
			noLicense: `${name} cần license. Hãy nhập mã license đã mua.`,
			invalid: `License của ${name} không hợp lệ. Hãy nhập lại mã license.`,
			otherMachine: `License của ${name} được cấp cho máy khác. Hãy nhập mã license trên máy này.`,
			otherExtension: `License hiện có không dùng cho ${name}. Hãy nhập đúng mã license.`,
			expired: `Cần kết nối mạng để gia hạn license ${name} (hết hạn dùng offline).`,
			noMachineId: `Không đọc được mã máy để kiểm tra license ${name}.`,
		};
		return { ok: false, reason, message: messages[reason] };
	};

	const check = async (force?: boolean): Promise<IGxdLicenseCheck> => {
		if (!force && lastOk && Date.now() - lastOk.at < CACHE_MS) {
			return lastOk.check;
		}
		lastOk = undefined;
		const commands = await vscode.commands.getCommands(true);
		if (!commands.includes(GET_TOKEN_COMMAND)) {
			return fail('notGxdOne');
		}
		let token: unknown;
		try {
			token = await vscode.commands.executeCommand(GET_TOKEN_COMMAND, options.extensionId);
		} catch {
			return fail('notGxdOne');
		}
		if (typeof token !== 'string' || !token) {
			return fail('noLicense');
		}
		machinePromise ??= readMachineGuid().then(guid => (guid ? hashGxdMachine(guid) : undefined));
		const machine = await machinePromise;
		if (!machine) {
			return fail('noMachineId');
		}
		const result = verifyGxdExtensionToken({ token, extensionId: options.extensionId, machine });
		if (!result.ok) {
			return fail(result.reason);
		}
		const ok: IGxdLicenseCheck = { ok: true, licenseExp: result.licenseExp };
		lastOk = { at: Date.now(), check: ok };
		return ok;
	};

	const activate = async (): Promise<boolean> => {
		const commands = await vscode.commands.getCommands(true);
		if (!commands.includes(ACTIVATE_COMMAND)) {
			return false;
		}
		await vscode.commands.executeCommand(ACTIVATE_COMMAND, options.extensionId);
		return (await check(true)).ok;
	};

	const renderBlocked = (webview: vscode.Webview, result: IGxdLicenseCheck, onLicensed: () => unknown): vscode.Disposable => {
		const canActivate = result.reason !== 'notGxdOne' && result.reason !== 'noMachineId';
		const nonce = createHash('sha256').update(String(Math.random())).digest('hex').slice(0, 16);
		webview.options = { enableScripts: canActivate };
		const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
		webview.html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);display:flex;align-items:center;justify-content:center;height:90vh}
.box{max-width:520px;text-align:center}h2{font-weight:600}button{margin-top:16px;padding:8px 18px;border:0;border-radius:3px;cursor:pointer;
background:var(--vscode-button-background);color:var(--vscode-button-foreground)}</style></head>
<body><div class="box"><h2>${esc(name)}</h2><p>${esc(result.message ?? '')}</p>
${canActivate ? `<button id="go">Nhập license</button><script nonce="${nonce}">const vs=acquireVsCodeApi();document.getElementById('go').onclick=()=>vs.postMessage({type:'gxd-license-activate'});</script>` : ''}
</div></body></html>`;
		return webview.onDidReceiveMessage(async message => {
			if (message?.type === 'gxd-license-activate' && await activate()) {
				await onLicensed();
			}
		});
	};

	return { check, renderBlocked, activate };
}
