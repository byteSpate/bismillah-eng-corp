/* eslint-disable */
// Recording kit for the handover videos and manual pictures: Bangla captions, a visible pointer, title cards.
import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { CSRF } from './helpers';
export const OUT = '../../handover';
export const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

export async function api(playwright: any, baseURL: string, login: string, password: string) {
  const c = await playwright.request.newContext({ baseURL });
  const r = await c.post('/api/auth/login', { headers: CSRF, data: { login, password } }); expect(r.ok()).toBe(true);
  let n = 0;
  const post = async (url: string, data: object): Promise<any> => {
    const res = await c.post(url, { headers: { ...CSRF, 'Idempotency-Key': `demo-${Date.now()}-${n++}` }, data });
    const body: any = await res.json(); if (!res.ok()) throw new Error(`${url} ${JSON.stringify(body)}`); return body.data;
  };
  const get = async (url: string): Promise<any> => ((await (await c.get(url)).json()) as any).data;
  /** The film shows a person's role, not the test database's name for them. */
  const rename = async (name: string) => { const me = (await get('/api/users')).find((u: any) => u.phone === login); const r2 = await c.patch(`/api/users/${me.id}`, { headers: CSRF, data: { name } }); if (!r2.ok()) throw new Error(await r2.text()); };
  return { post, get, rename };
}
export async function makeUser(playwright: any, baseURL: string, admin: any, data: any, password: string) {
  const made = await admin.post('/api/users', data);
  const own = await api(playwright, baseURL, data.phone, made.temporaryPassword);
  await own.post('/api/auth/change-password', { currentPassword: made.temporaryPassword, newPassword: password });
}

export class Demo {
  private started = 0;
  private spoken: { file: string; at: number }[] = [];
  private voice: Record<string, { file: string; ms: number }>;
  constructor(public page: Page, private app: string) {
    const f = `${OUT}/source/voice/${app}.json`; this.voice = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
  }
  /** Notes when a line is spoken (join-voice.py puts it there) and gives the time it needs. */
  private speak(text: string, silent: number): number {
    const v = this.voice[text]; if (!v) { if (Object.keys(this.voice).length) throw new Error(`No voice for: ${text}`); return silent; }
    this.spoken.push({ file: v.file, at: Date.now() - this.started }); return Math.max(v.ms + 350, 1500);
  }
  static async open(browser: Browser, baseURL: string, app: string) {
    const size = { width: 1366, height: 768 };
    const ctx = await browser.newContext({ baseURL, viewport: size, recordVideo: { dir: `${OUT}/source/raw`, size } });
    const started = Date.now(); const page = await ctx.newPage(); page.setDefaultTimeout(15_000);
    await page.addInitScript(() => {
      addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style');
        s.textContent = `#dm-cap{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);max-width:1100px;padding:10px 24px;border-radius:10px;background:#fff;color:#111;font:600 23px/1.45 'Nirmala UI',sans-serif;text-align:center;box-shadow:0 6px 30px #000c;z-index:2147483646;pointer-events:none}
#dm-cur{position:fixed;width:26px;height:26px;margin:-13px;border-radius:50%;background:#ffd400b0;border:2px solid #fff;z-index:2147483645;pointer-events:none;left:-50px;top:-50px}
#dm-card{position:fixed;inset:0;background:#0b1220;color:#fff;display:flex;flex-direction:column;gap:18px;align-items:center;justify-content:center;text-align:center;font-family:'Nirmala UI',sans-serif;z-index:2147483647}
#dm-card b{font-size:52px}#dm-card span{font-size:27px;color:#c3cbdc;max-width:1000px;line-height:1.5}`;
        document.head.append(s);
        const c = document.createElement('div'); c.id = 'dm-cur'; document.body.append(c);
        addEventListener('mousemove', (e) => { c.style.left = `${e.clientX}px`; c.style.top = `${e.clientY}px`; }, true);
      });
    });
    const demo = new Demo(page, app); demo.started = started; return demo;
  }
  async say(text: string) {
    await this.page.evaluate((t) => { let e = document.getElementById('dm-cap'); if (!e) { e = document.createElement('div'); e.id = 'dm-cap'; document.body.append(e); } e.textContent = t; }, text);
    await this.page.waitForTimeout(this.speak(text, Math.max(2200, text.length * 58)));
  }
  async card(title: string, sub: string, ms = 3200) {
    await this.page.evaluate(([a, b]) => { document.getElementById('dm-cap')?.remove(); const d = document.createElement('div'); d.id = 'dm-card'; const h = document.createElement('b'); h.textContent = a; const s = document.createElement('span'); s.textContent = b; d.append(h, s); document.body.append(d); }, [title, sub]);
    await this.page.waitForTimeout(this.speak(`${title}|${sub}`, ms)); await this.page.evaluate(() => document.getElementById('dm-card')?.remove());
  }
  async click(l: Locator) {
    const el = l.first(); await el.waitFor(); await el.scrollIntoViewIfNeeded();
    const b = await el.boundingBox(); if (b) await this.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 14 });
    await this.page.waitForTimeout(260);
    // A caption belongs to its page: drop it when moving on through the menu.
    if (await el.evaluate((n) => Boolean(n.closest('nav')))) await this.page.evaluate(() => document.getElementById('dm-cap')?.remove());
    await el.click(); await this.page.waitForTimeout(350);
  }
  async type(l: Locator, text: string) { await this.click(l); await l.first().fill(''); await l.first().pressSequentially(text, { delay: 45 }); await this.page.waitForTimeout(250); }
  btn(name: string | RegExp, scope: any = this.page): Locator { return scope.getByRole('button', { name, exact: typeof name === 'string' }); }
  nav(name: string): Locator { return this.page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }); }
  link(name: string | RegExp): Locator { return this.page.getByRole('main').getByRole('link', { name, exact: typeof name === 'string' }); }
  async pick(label: string, option: string) { await this.click(this.page.getByLabel(label, { exact: true })); await this.click(this.page.getByRole('option', { name: option, exact: true })); }
  async shot(name: string, page: Page = this.page) {
    await page.waitForLoadState('networkidle'); await page.waitForTimeout(350);
    await page.evaluate(() => { for (const i of ['dm-cap', 'dm-cur']) { const e = document.getElementById(i); if (e) e.style.visibility = 'hidden'; } document.querySelectorAll<HTMLElement>('[data-sonner-toaster]').forEach((e) => (e.style.visibility = 'hidden')); });
    await page.screenshot({ path: `${OUT}/source/shots/${this.app}-${name}.png` });
    await page.evaluate(() => { for (const i of ['dm-cap', 'dm-cur']) { const e = document.getElementById(i); if (e) e.style.visibility = ''; } document.querySelectorAll<HTMLElement>('[data-sonner-toaster]').forEach((e) => (e.style.visibility = '')); });
  }
  async as(phone: string, password: string, title: string, sub: string) {
    await this.page.context().clearCookies(); await this.page.goto('/login'); await this.card(title, sub);
    await this.type(this.page.getByLabel('Phone or email'), phone); await this.page.getByLabel('Password').fill(password); await this.click(this.btn('Log in'));
    await expect(this.page).not.toHaveURL(/login/); await this.page.waitForLoadState('networkidle');
  }
  async finish() { const v = this.page.video(); const total = Date.now() - this.started; await this.page.context().close(); await v?.saveAs(`${OUT}/source/${this.app}.webm`); writeFileSync(`${OUT}/source/voice/${this.app}.times.json`, JSON.stringify({ total, lines: this.spoken }, null, 1)); }
}
