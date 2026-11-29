import { AfterViewInit, Component, ElementRef, EventEmitter, Input, NgZone, OnChanges, OnDestroy, Output, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import * as L from 'leaflet';
import { coucheOsm, creerCarte } from '../data/carte';
import { TOMTOM_KEY } from '../data/tomtom';

/** Centre approximatif de la RDC : vue par défaut tant qu'aucun point n'est choisi. */
const CENTRE_RDC: L.LatLngTuple = [-2.88, 23.65];

export interface PositionChoisie {
  lat: number;
  lng: number;
  /** Comment le point a été choisi : sert à remplir la méthode de collecte. */
  source: 'carte' | 'recherche' | 'appareil' | 'collage';
  precisionM?: number;
}

interface Resultat { libelle: string; lat: number; lng: number }

/**
 * Choix d'un point GPS sans taper de chiffres : clic sur la carte (ou déplacement du repère),
 * recherche d'une adresse / d'un lieu, position de l'appareil, ou collage d'un lien Google Maps /
 * d'un couple « lat, lng ». Les coordonnées exactes restent affichées et modifiables à la main.
 */
@Component({
  selector: 'app-selecteur-position',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="space-y-2">
      @if (actif) {
        <div class="flex flex-wrap gap-2">
          <div class="relative min-w-0 flex-1">
            <input name="spRecherche" class="input w-full pr-9" [placeholder]="'Rechercher un lieu (ex. Hôpital de Kalemie)'" aria-label="Rechercher un lieu"
                   [(ngModel)]="requete" [ngModelOptions]="{ standalone: true }" (keydown.enter)="$event.preventDefault(); rechercher()" (paste)="coller($event)">
            <button type="button" class="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-brand-600" (click)="rechercher()" aria-label="Rechercher">
              <i class="fa-solid" [class]="recherche ? 'fa-spinner fa-spin' : 'fa-magnifying-glass'"></i>
            </button>
            @if (resultats.length) {
              <ul class="absolute z-[1000] mt-1 max-h-60 w-full overflow-auto rounded-xl bg-white py-1 text-sm shadow-lg ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
                @for (r of resultats; track $index) {
                  <li><button type="button" class="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800" (click)="choisirResultat(r)">{{ r.libelle }}</button></li>
                }
              </ul>
            }
          </div>
          <button type="button" class="btn-secondary whitespace-nowrap" (click)="localiser()" [disabled]="localisation">
            <i class="fa-solid" [class]="localisation ? 'fa-spinner fa-spin' : 'fa-location-crosshairs'"></i> Ma position
          </button>
        </div>
      }
      <div #carte class="h-72 w-full overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700"
           [class.cursor-crosshair]="actif" role="region" aria-label="Carte : cliquez pour placer l'établissement"></div>
      <p class="text-xs" [class]="message.erreur ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'">
        @if (message.texte) { {{ message.texte }} }
        @else if (lat != null && lng != null) {
          <i class="fa-solid fa-location-dot mr-1 text-rose-500"></i> Point retenu : <span class="font-mono">{{ lat.toFixed(5) }}, {{ lng.toFixed(5) }}</span>
          @if (actif) { — déplacez le repère ou cliquez ailleurs pour corriger. }
        } @else if (actif) {
          <i class="fa-solid fa-hand-pointer mr-1"></i> Cliquez sur la carte à l’emplacement de l’établissement (zoomez avec la molette, « Satellite » aide à voir les bâtiments).
        }
      </p>
    </div>
  `,
})
export class SelecteurPositionComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() lat: number | null = null;
  @Input() lng: number | null = null;
  @Input() actif = true;
  /** Texte proposé pour la recherche (adresse déjà saisie). */
  @Input() suggestion = '';
  @Output() choisi = new EventEmitter<PositionChoisie>();

  @ViewChild('carte', { static: true }) carteRef!: ElementRef<HTMLDivElement>;

  private zone = inject(NgZone);
  private carte?: L.Map;
  private redimension?: ResizeObserver;
  private repere?: L.Marker;

  requete = '';
  resultats: Resultat[] = [];
  recherche = false;
  localisation = false;
  message: { texte: string; erreur: boolean } = { texte: '', erreur: false };

  ngAfterViewInit(): void {
    if (!this.requete) this.requete = this.suggestion;
    this.zone.runOutsideAngular(() => {
      const osm = coucheOsm();
      const satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19, updateWhenZooming: false, attribution: 'Imagerie &copy; Esri, Maxar, Earthstar Geographics',
      });
      const point = this.point();
      ({ carte: this.carte, redimension: this.redimension } = creerCarte(this.carteRef.nativeElement, {
        center: point ?? CENTRE_RDC, zoom: point ? 16 : 5, layers: [osm],
      }));
      L.control.layers({ Plan: osm, Satellite: satellite }).addTo(this.carte);
      L.control.scale({ imperial: false }).addTo(this.carte);
      this.carte.on('click', ev => {
        if (this.actif) this.zone.run(() => this.placer(ev.latlng.lat, ev.latlng.lng, 'carte', false));
      });
      this.majRepere(false);
    });
  }

  ngOnChanges(): void {
    if (!this.requete && this.suggestion) this.requete = this.suggestion;
    this.majRepere(false);
  }

  ngOnDestroy(): void {
    this.redimension?.disconnect();
    this.carte?.remove();
  }

  private point(): L.LatLngTuple | null {
    const ok = this.lat != null && this.lng != null && Math.abs(this.lat) <= 90 && Math.abs(this.lng) <= 180;
    return ok ? [this.lat!, this.lng!] : null;
  }

  /** Repère sur le point courant (créé, déplacé ou retiré) ; recentre si demandé. */
  private majRepere(centrer: boolean): void {
    if (!this.carte) return;
    const p = this.point();
    this.zone.runOutsideAngular(() => {
      if (!p) {
        this.repere?.remove();
        this.repere = undefined;
        return;
      }
      if (!this.repere) {
        this.repere = L.marker(p, { draggable: this.actif, autoPan: true, icon: ICONE }).addTo(this.carte!);
        this.repere.on('dragend', () => {
          const ll = this.repere!.getLatLng();
          this.zone.run(() => this.placer(ll.lat, ll.lng, 'carte', false));
        });
      } else {
        this.repere.setLatLng(p);
      }
      if (this.actif) this.repere.dragging?.enable(); else this.repere.dragging?.disable();
      if (centrer) this.carte!.setView(p, Math.max(this.carte!.getZoom(), 16));
    });
  }

  private placer(lat: number, lng: number, source: PositionChoisie['source'], centrer: boolean, precisionM?: number): void {
    this.lat = +lat.toFixed(6);
    this.lng = +lng.toFixed(6);
    this.message = { texte: '', erreur: false };
    this.resultats = [];
    this.majRepere(centrer);
    this.choisi.emit({ lat: this.lat, lng: this.lng, source, precisionM });
  }

  /** Recherche d'un lieu en RDC (TomTom) ; un couple « lat, lng » collé est pris tel quel. */
  async rechercher(): Promise<void> {
    const q = this.requete.trim();
    if (!q) return;
    const direct = lireCoordonnees(q);
    if (direct) {
      this.placer(direct[0], direct[1], 'collage', true);
      return;
    }
    this.recherche = true;
    this.message = { texte: '', erreur: false };
    try {
      const rep = await fetch(`https://api.tomtom.com/search/2/search/${encodeURIComponent(q)}.json?key=${TOMTOM_KEY}&countrySet=CD&language=fr-FR&limit=6`);
      const json = rep.ok ? await rep.json() : { results: [] };
      this.resultats = (json.results ?? []).map((r: any) => ({
        libelle: [r.poi?.name, r.address?.freeformAddress].filter(Boolean).join(' — '),
        lat: r.position.lat, lng: r.position.lon,
      }));
      if (!this.resultats.length) this.message = { texte: 'Aucun lieu trouvé. Essayez la ville ou le quartier, puis cliquez sur la carte.', erreur: true };
      else if (this.resultats.length === 1) this.choisirResultat(this.resultats[0]);
    } catch {
      this.message = { texte: 'Recherche indisponible (connexion ?). Cliquez directement sur la carte.', erreur: true };
    } finally {
      this.recherche = false;
    }
  }

  /** Le résultat recentre la carte : l'utilisateur affine ensuite d'un clic sur le bâtiment. */
  choisirResultat(r: Resultat): void {
    this.requete = r.libelle;
    this.placer(r.lat, r.lng, 'recherche', true);
    this.message = { texte: 'Lieu trouvé : vérifiez le repère et cliquez sur le bâtiment exact si besoin.', erreur: false };
  }

  /** Collage d'un lien Google Maps / OpenStreetMap ou de coordonnées : placé immédiatement. */
  coller(ev: ClipboardEvent): void {
    const texte = ev.clipboardData?.getData('text') ?? '';
    const c = lireCoordonnees(texte);
    if (!c) return;
    ev.preventDefault();
    this.requete = '';
    this.placer(c[0], c[1], 'collage', true);
  }

  localiser(): void {
    if (!navigator.geolocation) {
      this.message = { texte: 'Géolocalisation indisponible sur cet appareil. Cliquez sur la carte.', erreur: true };
      return;
    }
    this.localisation = true;
    navigator.geolocation.getCurrentPosition(
      pos => this.zone.run(() => {
        this.localisation = false;
        this.placer(pos.coords.latitude, pos.coords.longitude, 'appareil', true, Math.round(pos.coords.accuracy));
      }),
      () => this.zone.run(() => {
        this.localisation = false;
        this.message = { texte: 'Position introuvable (autorisez la localisation). Cliquez sur la carte.', erreur: true };
      }),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }
}

/**
 * Coordonnées lues dans un texte : « -4.32, 15.31 », lien Google Maps (@lat,lng ou ?q=lat,lng),
 * lien OpenStreetMap (mlat/mlon ou #map=z/lat/lng). Null si rien de valable.
 */
export function lireCoordonnees(texte: string): [number, number] | null {
  const t = decodeURIComponent(texte.trim());
  const motifs = [
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /mlat=(-?\d+(?:\.\d+)?).*mlon=(-?\d+(?:\.\d+)?)/,
    /#map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /^(-?\d+(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)$/,
  ];
  for (const m of motifs) {
    const r = t.match(m);
    if (!r) continue;
    const lat = parseFloat(r[1].replace(',', '.'));
    const lng = parseFloat(r[2].replace(',', '.'));
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return [lat, lng];
  }
  return null;
}

/** Épingle rouge dont la pointe est sur le point exact. */
const ICONE = L.divIcon({
  className: '',
  html: '<i class="fa-solid fa-location-dot text-4xl text-rose-600 drop-shadow-[0_2px_2px_rgb(0_0_0/0.4)]"></i>',
  iconSize: [28, 36],
  iconAnchor: [14, 34],
});
