import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AvatarComponent } from '../../components/avatar.component';
import { aujourdhui, dateHeureFr, heureFr, jourLocal } from '../../data/format';
import { PatientesService, RendezVousAgenda, StatutRdv } from '../../data/patientes.service';
import { messageErreur } from '../../data/session.service';

type Filtre = 'À venir' | 'Aujourd’hui' | 'Absences' | 'Tous';
const ACTIFS: StatutRdv[] = ['Planifié', 'Confirmé', 'Reporté'];
type PatienteRdv = NonNullable<RendezVousAgenda['patiente']>;

/** Chiffres du matricule sans les zéros de tête : « AC-PAT-000042 », « 000042 » et « 42 » sont équivalents. */
const chiffres = (m: string) => (m.match(/\d+/g)?.join('') ?? '').replace(/^0+/, '');

/** Agenda des rendez-vous prénatals (médecins) : 30 jours passés à 90 jours à venir. */
@Component({
  selector: 'app-appointments',
  standalone: true,
  imports: [RouterLink, FormsModule, AvatarComponent],
  template: `
<div class="mx-auto max-w-7xl space-y-6">
  <div>
    <h1 class="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Rendez-vous & rappels</h1>
    <p class="mt-1 text-sm text-slate-500 dark:text-slate-400">Agenda des consultations prénatales. Rappels envoyés avec un texte discret, sans détail médical. Les reports et annulations se font depuis le dossier, avec motif.</p>
  </div>

  <div class="grid gap-4 sm:grid-cols-4">
    @for (s of stats(); track s.label) {
      <div class="card flex items-center gap-4 p-4">
        <div class="flex h-11 w-11 items-center justify-center rounded-xl {{ s.color }}"><i class="fa-solid {{ s.icon }}"></i></div>
        <div>
          @if (chargement() && !rdvs().length) { <div class="skeleton mb-1.5 h-7 w-10"></div> } @else { <p class="text-2xl font-bold text-slate-900 dark:text-white">{{ s.value }}</p> }
          <p class="text-xs text-slate-500 dark:text-slate-400">{{ s.label }}</p>
        </div>
      </div>
    }
  </div>

  @if (erreur()) {
    <div class="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200" role="alert">
      <i class="fa-solid fa-circle-exclamation mt-0.5"></i><span>{{ erreur() }}</span>
    </div>
  }

  <div class="card overflow-hidden">
    <div class="card-header flex-wrap">
      <h2 class="card-title"><i class="fa-solid fa-calendar-days text-brand-600 dark:text-brand-400"></i> Agenda</h2>
      <div class="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs font-semibold">
        @for (f of filtres; track f) {
          <button class="rounded-lg px-3 py-1.5 transition" [class]="filtre() === f ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400'" (click)="filtre.set(f)">{{ f }}</button>
        }
      </div>
    </div>
    <ul class="divide-y divide-slate-100 dark:divide-slate-800">
      @if (chargement() && !rdvs().length) {
        @for (i of [1, 2, 3, 4]; track i) {
          <li class="flex items-center gap-4 px-5 py-4" aria-hidden="true"><div class="skeleton h-14 w-14 rounded-xl"></div><div class="flex-1 space-y-2"><div class="skeleton h-4 w-48"></div><div class="skeleton h-3 w-64"></div></div><div class="skeleton h-5 w-20 rounded-full"></div></li>
        }
      }
      @for (r of liste(); track r.id) {
        <li class="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
          <div class="flex flex-1 items-center gap-4">
            <div class="flex h-14 w-14 flex-none flex-col items-center justify-center rounded-xl ring-1"
                 [class]="r.statut === 'Absent' ? 'bg-rose-50 dark:bg-rose-500/10 ring-rose-200 dark:ring-rose-500/30 text-rose-700 dark:text-rose-300' : 'bg-slate-50 dark:bg-slate-800/50 ring-slate-200 dark:ring-slate-700 text-slate-900 dark:text-white'">
              <span class="text-lg font-bold leading-none">{{ jourLocal(r.date).slice(8) }}</span>
              <span class="text-[10px] font-semibold uppercase opacity-70">{{ mois[+jourLocal(r.date).slice(5, 7)] }}</span>
            </div>
            <div class="min-w-0">
              @if (r.patiente) {
                <button type="button" (click)="demanderMatricule(r.patiente)" class="text-left font-medium text-slate-900 dark:text-white hover:text-brand-700 dark:hover:text-brand-300">{{ r.patiente.prenom }} {{ r.patiente.nom }} {{ r.patiente.postnom }}</button>
              }
              @if (r.enfant) {
                <a [routerLink]="['/admin/enfants', r.enfant.numero]" class="badge ml-1 bg-pink-50 text-pink-700 ring-1 ring-pink-200 hover:bg-pink-100 dark:bg-pink-500/10 dark:text-pink-300 dark:ring-pink-500/30"><i class="fa-solid fa-baby"></i> {{ r.enfant.prenom || 'Bébé' }}</a>
              }
              <p class="text-sm text-slate-500 dark:text-slate-400">{{ r.motif }} · {{ heure(r.date) }} · @if (r.patiente) { <span class="font-mono text-xs" title="Matricule masqué : demandez-le à la patiente">AC-PAT-••••••</span> }</p>
              @if (r.statut === 'Reporté' && r.historique.length) {
                <p class="text-xs text-amber-700 dark:text-amber-300"><i class="fa-solid fa-clock-rotate-left mr-1"></i>Reporté — {{ r.historique[r.historique.length - 1].motif }}</p>
              }
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2 sm:justify-end">
            @if (r.canalRappel !== 'Aucun') {
              <span class="badge bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"><i class="{{ canalIcon(r.canalRappel) }}"></i> {{ r.canalRappel }}</span>
            } @else {
              <span class="badge bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400" title="Aucun rappel ne sera envoyé"><i class="fa-solid fa-ban"></i> Sans rappel</span>
            }
            <span class="badge {{ statutClass(r.statut) }}">{{ r.statut }}</span>
            @if (r.patiente) {
              <button type="button" (click)="demanderMatricule(r.patiente)" class="btn-secondary px-3 py-1.5 text-xs"><i class="fa-solid fa-lock text-[10px]"></i> Dossier</button>
            }
          </div>
        </li>
      } @empty {
        @if (!chargement()) { <li class="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">Aucun rendez-vous pour ce filtre.</li> }
      }
    </ul>
  </div>

  <div class="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-sm text-slate-600 dark:text-slate-300">
    <i class="fa-solid fa-bell mt-0.5 text-brand-600 dark:text-brand-400"></i>
    <p>Les rappels n’affichent jamais de diagnostic ni de détail de grossesse. Un rendez-vous reste visible dans l’agenda même si son rappel échoue.</p>
  </div>
</div>

<!-- Ouverture d'un dossier : la patiente donne son matricule (affiché dans son application). -->
@if (aOuvrir; as p) {
  <div class="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="titre-matricule" (keydown.escape)="fermerMatricule()">
    <div class="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" (click)="fermerMatricule()"></div>
    <form class="card relative w-full max-w-md p-6" (ngSubmit)="verifierMatricule()">
      <div class="flex items-center gap-3">
        <app-avatar [prenom]="p.prenom || p.nom" [nomFamille]="p.nom" class="h-12 w-12 rounded-full text-sm" />
        <div>
          <h2 id="titre-matricule" class="text-lg font-semibold text-slate-900 dark:text-white">Ouvrir le dossier</h2>
          <p class="text-sm text-slate-500 dark:text-slate-400">{{ p.prenom }} {{ p.nom }} {{ p.postnom }}</p>
        </div>
      </div>
      <p class="mt-4 text-sm text-slate-600 dark:text-slate-300">
        Demandez à la patiente son <b>matricule</b> : il figure dans son application AMI (Profil) et sur sa carte.
      </p>
      <label class="mt-3 block text-xs font-semibold text-slate-500 dark:text-slate-400" for="matricule-patiente">Matricule de la patiente</label>
      <input id="matricule-patiente" name="matricule" class="input mt-1 font-mono uppercase tracking-wide" placeholder="AC-PAT-000123" autocomplete="off" autofocus
             [(ngModel)]="matriculeSaisi" (ngModelChange)="erreurMatricule = ''" [class.border-rose-400]="erreurMatricule">
      @if (erreurMatricule) { <p class="mt-2 text-sm text-rose-600 dark:text-rose-400" role="alert"><i class="fa-solid fa-circle-xmark mr-1"></i>{{ erreurMatricule }}</p> }
      <div class="mt-5 flex justify-end gap-2">
        <button type="button" class="btn-secondary" (click)="fermerMatricule()">Annuler</button>
        <button type="submit" class="btn-primary" [disabled]="!matriculeSaisi.trim() || bloque"><i class="fa-solid fa-unlock"></i> Ouvrir le dossier</button>
      </div>
    </form>
  </div>
}
  `,
})
export class AppointmentsComponent {
  private service = inject(PatientesService);
  private router = inject(Router);
  dateHeure = dateHeureFr;
  heure = heureFr;
  jourLocal = jourLocal;
  mois = ['', 'jan', 'fév', 'mar', 'avr', 'mai', 'juin', 'juil', 'août', 'sep', 'oct', 'nov', 'déc'];
  filtres: Filtre[] = ['À venir', 'Aujourd’hui', 'Absences', 'Tous'];
  filtre = signal<Filtre>('À venir');

  rdvs = signal<RendezVousAgenda[]>([]);
  chargement = signal(true);
  erreur = signal('');

  constructor() {
    const du = new Date(Date.now() - 30 * 86400000);
    const au = new Date(Date.now() + 90 * 86400000);
    this.service.agenda(du, au)
      .then(l => this.rdvs.set(l))
      .catch(err => this.erreur.set(messageErreur(err)))
      .finally(() => this.chargement.set(false));
  }

  stats = computed(() => {
    const l = this.rdvs();
    const auj = aujourdhui();
    const dans7 = Date.now() + 7 * 86400000;
    return [
      { label: 'Aujourd’hui', value: l.filter(r => jourLocal(r.date) === auj && ACTIFS.includes(r.statut)).length, icon: 'fa-calendar-day', color: 'bg-brand-50 dark:bg-brand-500/10 text-brand-700 dark:text-brand-300' },
      { label: '7 prochains jours', value: l.filter(r => ACTIFS.includes(r.statut) && new Date(r.date).getTime() >= Date.now() && new Date(r.date).getTime() <= dans7).length, icon: 'fa-calendar-week', color: 'bg-sky-50 dark:bg-sky-500/10 text-sky-600 dark:text-sky-400' },
      { label: 'Effectués (30 j)', value: l.filter(r => r.statut === 'Effectué').length, icon: 'fa-calendar-check', color: 'bg-accent-50 dark:bg-accent-500/10 text-accent-600 dark:text-accent-400' },
      { label: 'Absences (30 j)', value: l.filter(r => r.statut === 'Absent').length, icon: 'fa-calendar-xmark', color: 'bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400' },
    ];
  });

  liste = computed(() => {
    const l = this.rdvs();
    const auj = aujourdhui();
    switch (this.filtre()) {
      case 'À venir': return l.filter(r => ACTIFS.includes(r.statut) && jourLocal(r.date) >= auj);
      case 'Aujourd’hui': return l.filter(r => jourLocal(r.date) === auj);
      case 'Absences': return l.filter(r => r.statut === 'Absent' || (ACTIFS.includes(r.statut) && jourLocal(r.date) < auj)).reverse();
      default: return l;
    }
  });

  // --- Ouverture protégée par le matricule de la patiente (comme la page Patientes) ----------
  aOuvrir: PatienteRdv | null = null;
  matriculeSaisi = '';
  erreurMatricule = '';
  private essais = 0;
  /** Après 5 erreurs, la fenêtre se ferme : il faut la rouvrir (pas d'essais en rafale). */
  bloque = false;

  demanderMatricule(p: PatienteRdv): void {
    this.aOuvrir = p;
    this.matriculeSaisi = '';
    this.erreurMatricule = '';
    this.essais = 0;
    this.bloque = false;
  }

  fermerMatricule(): void {
    this.aOuvrir = null;
  }

  verifierMatricule(): void {
    const p = this.aOuvrir;
    if (!p || this.bloque) return;
    const saisi = chiffres(this.matriculeSaisi);
    if (saisi && saisi === chiffres(p.numero)) {
      this.aOuvrir = null;
      this.router.navigate(['/admin/patientes', p.numero]);
      return;
    }
    this.essais++;
    if (this.essais >= 5) {
      this.bloque = true;
      this.erreurMatricule = 'Trop d’erreurs. Vérifiez le matricule auprès de la patiente, puis rouvrez le dossier.';
      setTimeout(() => this.fermerMatricule(), 2500);
    } else {
      this.erreurMatricule = 'Ce matricule ne correspond pas à cette patiente.';
    }
  }

  canalIcon(c: string): string {
    return { SMS: 'fa-solid fa-comment-sms', Appel: 'fa-solid fa-phone', WhatsApp: 'fa-brands fa-whatsapp' }[c] ?? 'fa-solid fa-ban';
  }

  statutClass(s: StatutRdv): string {
    return {
      'Planifié': 'bg-brand-50 dark:bg-brand-500/10 text-brand-700 dark:text-brand-300',
      'Confirmé': 'bg-accent-50 dark:bg-accent-500/10 text-accent-700 dark:text-accent-300',
      'Reporté': 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300',
      'Effectué': 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
      'Annulé': 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400',
      'Absent': 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300',
    }[s];
  }
}
