import {TestBed} from '@angular/core/testing';
import {provideRouter, Router, withComponentInputBinding} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {routes} from '../../app.routes';

async function openDemo(url = '/demo/highway') {
  const harness = await RouterTestingHarness.create(url);
  const router = TestBed.inject(Router);
  const page = harness.fixture.nativeElement as HTMLElement;

  function button(label: string) {
    const match = Array.from(page.querySelectorAll('button')).find(item => item.textContent?.trim() === label);
    if (!match) throw new Error(`Could not find button "${label}".`);
    return match;
  }

  function enter(field: string, value: string) {
    const input = page.querySelector<HTMLInputElement>(`#${field}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    harness.detectChanges();
  }

  async function run(preset?: string) {
    if (preset) {
      button(preset).click();
      harness.detectChanges();
    }
    button('Run guard').click();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  return {page, router, enter, run, navigate: (url: string) => harness.navigateByUrl(url)};
}

describe('Highway demo', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({providers: [provideRouter(routes, withComponentInputBinding())]});
  });

  it('links to the page from the demo navigation and suggests intersections for the typed highway', async () => {
    const {page, enter} = await openDemo();
    const link = page.querySelector('nav[aria-label="Demo navigation"] a[aria-current="page"]');
    expect(link?.textContent?.trim()).toBe('Highway (advanced)');
    expect(link?.getAttribute('href')).toBe('/demo/highway');

    enter('highway-code', 'A02');

    const options = page.querySelectorAll<HTMLOptionElement>('#highway-intersections option');
    expect(Array.from(options, option => option.value)).toEqual(['Kn Graz']);
    enter('fromIntersection', 'Kn Graz');
    expect(page.querySelector('#fromKilometer-hint')?.textContent).toContain('25–300 km');
    expect(page.querySelector('table')?.textContent).toContain('A03');
  });

  it('accepts a valid example and keeps the accepted URL open when a user types an unknown highway', async () => {
    const {page, router, enter, run} = await openDemo();
    await run('Valid range');
    const acceptedUrl = router.url;
    expect(page.querySelector('.status')?.textContent).toContain('Accepted');

    enter('highway-code', 'A99');
    await run();

    expect(router.url).toBe(acceptedUrl);
    expect(page.querySelector('.status')?.textContent).toContain('Blocked');
    expect(page.querySelector('.notes')?.textContent).toContain('“A99”');
    expect(page.querySelector('.urls')?.textContent).toContain('route=A99');
    expect(page.querySelector<HTMLInputElement>('#highway-code')?.value).toBe('A99');
  });

  it.each([
    ['Wrong intersection', ['fromIntersection', 'fromKilometer'], 'outside A01', '2 redirects'],
    ['Out of bounds', ['toKilometer'], 'accepts 0–500 km', '1 redirect'],
    ['Reversed range', ['fromKilometer', 'toKilometer'], 'start was greater than the end', '1 redirect'],
    ['Invalid number', ['fromKilometer'], 'must be a whole number', '1 redirect'],
  ] as const)('shows the repair for %s', async (preset, removed, reason, redirects) => {
    const {page, router, run} = await openDemo();

    await run(preset);

    expect(page.querySelector('.status')?.textContent).toContain('Repaired');
    expect(page.querySelector('.notes')?.textContent).toContain(reason);
    expect(page.querySelector('.result')?.textContent).toContain(redirects);
    const params = router.parseUrl(router.url).queryParamMap;
    expect(params.get('route')).toBe('A01');
    expect(params.get('toIntersection')).toBe('Kn Wels');
    expect(removed.every(field => !params.has(field))).toBe(true);
  });

  it('reports a repair even when the corrected URL is already active', async () => {
    const url = '/demo/highway?route=A01&toIntersection=Kn%20Wels&tag=keep#example';
    const {page, router, enter, run} = await openDemo(url);

    enter('toKilometer', '501');
    await run();

    expect(page.querySelector('.status')?.textContent).toContain('Repaired');
    expect(page.querySelector('.notes')?.textContent).toContain('accepts 0–500 km');
    expect(router.url).toBe(url);
  });

  it('loads URL values into the form and keeps an invalid edit until the guard is run', async () => {
    const url = '/demo/highway?route=A01&fromIntersection=Kn%20Linz&fromKilometer=00040';
    const {page, router, enter, run, navigate} = await openDemo(url);
    const kilometer = page.querySelector<HTMLInputElement>('#fromKilometer')!;
    expect(kilometer.value).toBe('00040');

    enter('fromKilometer', '12.5');
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(router.url).toBe(url);

    await run();
    expect(page.querySelector('.status')?.textContent).toContain('Repaired');
    expect(router.parseUrl(router.url).queryParamMap.has('fromKilometer')).toBe(false);
    expect(kilometer.value).toBe('12.5');

    await navigate('/demo/highway?route=A02&fromIntersection=Kn%20Graz&fromKilometer=00025');
    expect(page.querySelector<HTMLInputElement>('#highway-code')?.value).toBe('A02');
    expect(kilometer.value).toBe('00025');
    expect(page.querySelector('.status')).toBeNull();
  });
});
