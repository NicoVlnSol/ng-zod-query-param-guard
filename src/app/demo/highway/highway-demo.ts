import {Component, computed, inject, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {form, FormField} from '@angular/forms/signals';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationSkipped,
  NavigationSkippedCode,
  Router,
} from '@angular/router';
import type {Routes} from '@angular/router';
import {injectQueryParamFormModel} from '../../query-param-guard/signal-forms';
import {HighwayTrial, highwayGuard, highwayInputSchema, highways, highwaySchema} from './highway-query';

const blankDraft = {
  route: '',
  fromIntersection: '',
  fromKilometer: '',
  toIntersection: '',
  toKilometer: '',
} as const;
type Draft = Record<keyof typeof blankDraft, string>;
const fields = Object.keys(blankDraft) as (keyof Draft)[];
type Preset = {label: string; hint: string; values: Draft};

const validDraft: Draft = {
  route: 'A01',
  fromIntersection: 'Kn Linz',
  fromKilometer: '40',
  toIntersection: 'Kn Wels',
  toKilometer: '120',
};

const presets: Preset[] = [
  {label: 'Valid range', hint: 'Both endpoints are on A01 and the kilometer range is in order.', values: validDraft},
  {
    label: 'Unknown highway',
    hint: 'A99 fails the first lookup and blocks navigation.',
    values: {...validDraft, route: 'A99'},
  },
  {
    label: 'Wrong intersection',
    hint: 'Kn Graz belongs to A02. On A01, the guard removes it and its kilometer.',
    values: {...validDraft, fromIntersection: 'Kn Graz'},
  },
  {
    label: 'Out of bounds',
    hint: 'Kn Wels accepts 0–500 km. The guard removes 501 and keeps the intersection.',
    values: {...validDraft, toKilometer: '501'},
  },
  {
    label: 'Reversed range',
    hint: 'Both kilometers are in bounds, but the start is greater than the end.',
    values: {...validDraft, fromKilometer: '140'},
  },
  {
    label: 'Invalid number',
    hint: 'Zod removes the fractional kilometer before the custom checks run.',
    values: {...validDraft, fromKilometer: '12.5'},
  },
];

const endpointFields = [
  {label: 'Start', intersection: 'fromIntersection', kilometer: 'fromKilometer'},
  {label: 'End', intersection: 'toIntersection', kilometer: 'toKilometer'},
] as const;

const outcomes = {
  accepted: {label: 'Accepted', description: 'The submitted URL passed validation.'},
  repaired: {label: 'Repaired', description: 'The guard redirected to a corrected URL.'},
  blocked: {label: 'Blocked', description: 'Navigation was cancelled. The active URL stayed in place.'},
  error: {label: 'Navigation error', description: 'The router could not finish this attempt.'},
};

type TrialResult = {
  outcome: keyof typeof outcomes;
  requestedUrl: string;
  activeUrl: string;
  redirects: number;
  notes: string[];
};

@Component({
  selector: 'app-highway-demo',
  templateUrl: './highway-demo.html',
  styleUrl: './highway-demo.css',
  imports: [FormField],
})
export class HighwayDemo {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly urlFilters = injectQueryParamFormModel(highwayInputSchema, {emptyValues: blankDraft});

  protected readonly highways = highways;
  protected readonly presets = presets;
  protected readonly endpoints = endpointFields;
  protected readonly outcomes = outcomes;
  // Keep the experiment editable until Run guard so even invalid text reaches the guard.
  protected readonly draft = signal<Draft>(
    fields.some(field => this.urlFilters()[field] !== '') ? {...this.urlFilters()} : validDraft,
  );
  protected readonly highwayForm = form(this.draft);
  protected readonly selectedPreset = computed(() => presets.find(preset => preset.values === this.draft()));
  protected readonly selectedHighway = computed(() => highways.find(highway => highway.code === this.draft().route));
  protected readonly pending = signal(false);
  protected readonly result = signal<TrialResult | null>(null);
  protected readonly activeUrl = signal(this.router.url);

  constructor() {
    let previousFilters = this.urlFilters();
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (!(event instanceof NavigationEnd)) return;

      this.activeUrl.set(event.urlAfterRedirects);
      const current = this.urlFilters();
      const changed = fields.some(field => previousFilters[field] !== current[field]);
      previousFilters = current;

      // Adopt URL filters on external navigation and keep the submitted text after a trial.
      if (changed && !this.pending()) {
        this.draft.set({...current});
        this.result.set(null);
      }
    });
  }

  protected selectPreset(preset: Preset) {
    this.draft.set(preset.values);
  }

  protected clear() {
    this.draft.set(blankDraft);
  }

  protected kilometerHint(field: 'fromIntersection' | 'toIntersection') {
    const intersection = this.selectedHighway()?.intersections.find(item => item.name === this.draft()[field]);
    return intersection ? `${intersection.from}–${intersection.to} km inclusive` : 'Whole number, or leave blank';
  }

  protected async run(event: Event) {
    event.preventDefault();
    if (this.pending()) return;

    this.pending.set(true);
    this.result.set(null);
    const submitted = this.draft();
    const queryParams = Object.fromEntries(Object.entries(submitted).map(([field, value]) => [field, value || null]));
    const target = this.router.createUrlTree([], {
      relativeTo: this.route, queryParams, queryParamsHandling: 'merge', preserveFragment: true,
    });
    const requestedUrl = this.router.serializeUrl(target);
    const trial = new HighwayTrial();
    let redirects = 0;
    let returnedToActiveUrl = false;

    const events = this.router.events.subscribe(event => {
      if (this.router.currentNavigation()?.extras.info !== trial) return;
      if (event instanceof NavigationCancel && event.code === NavigationCancellationCode.Redirect) redirects++;
      if (event instanceof NavigationSkipped && event.code === NavigationSkippedCode.IgnoredSameUrlNavigation) {
        returnedToActiveUrl = true;
      }
    });

    try {
      const accepted = await this.router.navigateByUrl(target, {info: trial, onSameUrlNavigation: 'reload'});
      const activeUrl = this.router.url;
      const outcome = accepted || returnedToActiveUrl ? redirects ? 'repaired' : 'accepted' : 'blocked';
      const notes = [...trial.notes];
      if (outcome === 'repaired') {
        const params = this.router.parseUrl(activeUrl).queryParamMap;
        for (const endpoint of endpointFields) {
          const value = submitted[endpoint.kilometer];
          if (value && !params.has(endpoint.kilometer) && !highwaySchema.shape[endpoint.kilometer].safeParse(value).success) {
            notes.unshift(`${endpoint.label} kilometer “${value}” was removed because it must be a whole number.`);
          }
        }
      }
      this.result.set({outcome, requestedUrl, activeUrl, redirects, notes});
    } catch {
      this.result.set({outcome: 'error', requestedUrl, activeUrl: this.router.url, redirects, notes: []});
    } finally {
      events.unsubscribe();
      this.pending.set(false);
    }
  }
}

export const highwayRoutes: Routes = [{
  path: '',
  component: HighwayDemo,
  canActivate: [highwayGuard],
  runGuardsAndResolvers: 'always',
}];
