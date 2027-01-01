import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Globe } from 'lucide-react';

export type Locale = 'en' | 'af' | 'fr';

const LOCALE_LABELS: Record<Locale, string> = { en: 'English', af: 'Afrikaans', fr: 'Français' };

const DICT: Record<Locale, Record<string, string>> = {
  en: {
    'nav.marketplace': 'Marketplace',
    'nav.browseAll': 'Browse all',
    'nav.saved': 'Saved',
    'nav.myProjects': 'My projects',
    'nav.plans': 'Plans & teams',
    'nav.help': 'Help',
    'nav.about': 'About',
    'nav.billing': 'Billing',
    'nav.signIn': 'Sign in',
    'nav.getStarted': 'Get started',
    'nav.signOut': 'Sign out',
    'nav.account': 'Account & security',
    'nav.menu': 'Menu',
    'hero.title': 'Start from a proven foundation.',
    'hero.lead': 'Reviewed, versioned repositories deployed into your own private workspace with setup documentation and explicit limitations upfront.',
    'hero.searchPlaceholder': 'Search templates, e.g. booking, store, dashboard',
    'hero.search': 'Search',
    'section.featured': 'Featured templates',
    'section.featuredSub': 'Selected starting points from our active catalogue.',
    'section.recent': 'Recently published',
    'section.recentSub': 'Latest verified additions and releases.',
    'section.viewAll': 'View all',
    'section.browseAll': 'Browse all',
    'catalogue.all': 'All templates',
    'catalogue.filters': 'Filters',
    'catalogue.clear': 'Clear',
    'catalogue.emptyTitle': 'No templates match',
    'catalogue.emptyDesc': 'Try removing a filter or searching for something broader.',
    'saved.title': 'Saved templates',
    'saved.desc': 'Templates you bookmarked to revisit or launch later.',
    'saved.emptyTitle': 'No saved templates yet',
    'saved.emptyDesc': 'Tap Save on any template page to keep it here for quick access.',
    'saved.browse': 'Browse templates',
    'saved.remove': 'Remove',
    'projects.title': 'My projects',
    'projects.desc': 'Everything you own or have been invited to.',
    'projects.new': 'New project',
    'projects.all': 'All workspaces',
    'projects.personal': 'Personal',
    'projects.emptyTitle': 'No projects yet',
    'projects.emptyDesc': 'Pick a template and we will set up your private repository.',
    'checklist.title': 'Setup checklist',
    'checklist.desc': 'Track your launch steps from clone to production.',
    'checklist.cloned': 'Clone your private repository locally',
    'checklist.env': 'Copy .env.example and add required credentials',
    'checklist.team': 'Invite collaborators or link a team workspace',
    'checklist.deployed': 'Deploy via Vercel, Netlify, Render, or Cloudflare',
    'checklist.verified': 'Verify health checks and custom domain routing',
    'account.title': 'Account & security',
    'account.tabSecurity': 'Profile & security',
    'account.tabPrivacy': 'Privacy & POPIA',
    'account.tabDeveloper': 'API keys & referrals',
    'account.tabPush': 'Mobile & push',
    'account.scopes': 'Scopes',
    'account.logs': 'Delivery logs',
    'account.noDeliveries': 'No delivery attempts recorded yet.',
    'common.view': 'View',
    'common.free': 'Free to start',
    'common.contactSales': 'Contact sales',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.close': 'Close',
    'common.delete': 'Delete',
    'common.loading': 'Loading…',
    'common.dismiss': 'Dismiss',
    'mfa.title': 'Two-factor verification',
    'mfa.subtitle': 'Enter the 6-digit code from your authenticator app or a recovery code.',
    'mfa.verify': 'Verify & sign in',
  },
  af: {
    'nav.marketplace': 'Markplek',
    'nav.browseAll': 'Blaai deur alles',
    'nav.saved': 'Gestoord',
    'nav.myProjects': 'My projekte',
    'nav.plans': 'Planne & spanne',
    'nav.help': 'Hulp',
    'nav.about': 'Oor ons',
    'nav.billing': 'Fakturering',
    'nav.signIn': 'Meld aan',
    'nav.getStarted': 'Begin nou',
    'nav.signOut': 'Meld af',
    'nav.account': 'Rekening & sekuriteit',
    'nav.menu': 'Kieslys',
    'hero.title': 'Begin vanuit ’n beproefde grondslag.',
    'hero.lead': 'Gekontroleerde, weergawebeheerde bewaarplekke wat in jou eie privaat werkruimte ontplooi word met duidelike opstelgids en beperkings.',
    'hero.searchPlaceholder': 'Soek sjablone, bv. bespreking, winkel, paneelbord',
    'hero.search': 'Soek',
    'section.featured': 'Uitgeligte sjablone',
    'section.featuredSub': 'Geselekteerde beginpunte uit ons aktiewe katalogus.',
    'section.recent': 'Onlangs gepubliseer',
    'section.recentSub': 'Nuutste geverifieerde toevoegings en vrystellings.',
    'section.viewAll': 'Bekyk alles',
    'section.browseAll': 'Blaai deur alles',
    'catalogue.all': 'Alle sjablone',
    'catalogue.filters': 'Filters',
    'catalogue.clear': 'Maak skoon',
    'catalogue.emptyTitle': 'Geen sjablone pas nie',
    'catalogue.emptyDesc': 'Probeer ’n filter verwyder of soek na iets breër.',
    'saved.title': 'Gestoorde sjablone',
    'saved.desc': 'Sjablone wat jy gestoor het om later weer te bekyk of te loods.',
    'saved.emptyTitle': 'Nog geen gestoorde sjablone nie',
    'saved.emptyDesc': 'Klik Stoor op enige sjabloonbladsy om dit hier vir vinnige toegang te hou.',
    'saved.browse': 'Blaai deur sjablone',
    'saved.remove': 'Verwyder',
    'projects.title': 'My projekte',
    'projects.desc': 'Alles wat jy besit of waartoe jy genooi is.',
    'projects.new': 'Nuwe projek',
    'projects.all': 'Alle werkruimtes',
    'projects.personal': 'Persoonlik',
    'projects.emptyTitle': 'Nog geen projekte nie',
    'projects.emptyDesc': 'Kies ’n sjabloon en ons stel jou privaat bewaarplek op.',
    'checklist.title': 'Opstelkontrolelys',
    'checklist.desc': 'Volg jou bekendstellingstappe vanaf kloon tot produksie.',
    'checklist.cloned': 'Kloon jou privaat bewaarplek plaaslik',
    'checklist.env': 'Kopieer .env.example en voeg vereiste sleutels by',
    'checklist.team': 'Nooi medewerkers of koppel ’n spanwerkruimte',
    'checklist.deployed': 'Ontplooi via Vercel, Netlify, Render, of Cloudflare',
    'checklist.verified': 'Verifieer gesondheidstoetse en domeinroetering',
    'account.title': 'Rekening & sekuriteit',
    'account.tabSecurity': 'Profiel & sekuriteit',
    'account.tabPrivacy': 'Privaatheid & POPIA',
    'account.tabDeveloper': 'API-sleutels & verwysings',
    'account.tabPush': 'Mobiel & kennisgewings',
    'account.scopes': 'Bestekke',
    'account.logs': 'Afleweringsrekords',
    'account.noDeliveries': 'Nog geen afleweringspogings aangeteken nie.',
    'common.view': 'Bekyk',
    'common.free': 'Gratis om te begin',
    'common.contactSales': 'Kontak verkope',
    'common.save': 'Stoor',
    'common.cancel': 'Kanselleer',
    'common.close': 'Maak toe',
    'common.delete': 'Skrap',
    'common.loading': 'Laai tans…',
    'common.dismiss': 'Maak toe',
    'mfa.title': 'Tweefaktor-verifikasie',
    'mfa.subtitle': 'Voer die 6-syferkode vanaf jou verifikasie-app of ’n herstelkode in.',
    'mfa.verify': 'Verifieer & meld aan',
  },
  fr: {
    'nav.marketplace': 'Catalogue',
    'nav.browseAll': 'Tout parcourir',
    'nav.saved': 'Enregistrés',
    'nav.myProjects': 'Mes projets',
    'nav.plans': 'Offres & équipes',
    'nav.help': 'Aide',
    'nav.about': 'À propos',
    'nav.billing': 'Facturation',
    'nav.signIn': 'Connexion',
    'nav.getStarted': 'Commencer',
    'nav.signOut': 'Déconnexion',
    'nav.account': 'Compte & sécurité',
    'nav.menu': 'Menu',
    'hero.title': 'Partez d’une base éprouvée.',
    'hero.lead': 'Des dépôts vérifiés et versionnés, déployés dans votre propre espace privé avec documentation de mise en route et limites clairement indiquées.',
    'hero.searchPlaceholder': 'Rechercher des modèles, ex. réservation, boutique, tableau de bord',
    'hero.search': 'Rechercher',
    'section.featured': 'Modèles à la une',
    'section.featuredSub': 'Une sélection de bases prêtes à l’emploi de notre catalogue actif.',
    'section.recent': 'Publiés récemment',
    'section.recentSub': 'Derniers ajouts et versions vérifiées.',
    'section.viewAll': 'Voir tout',
    'section.browseAll': 'Tout parcourir',
    'catalogue.all': 'Tous les modèles',
    'catalogue.filters': 'Filtres',
    'catalogue.clear': 'Effacer',
    'catalogue.emptyTitle': 'Aucun modèle correspondant',
    'catalogue.emptyDesc': 'Essayez de retirer un filtre ou d’élargir votre recherche.',
    'saved.title': 'Modèles enregistrés',
    'saved.desc': 'Les modèles que vous avez mis de côté pour y revenir ou les lancer plus tard.',
    'saved.emptyTitle': 'Aucun modèle enregistré',
    'saved.emptyDesc': 'Cliquez sur Enregistrer sur une page de modèle pour le retrouver rapidement ici.',
    'saved.browse': 'Parcourir les modèles',
    'saved.remove': 'Retirer',
    'projects.title': 'Mes projets',
    'projects.desc': 'Tous les projets que vous possédez ou auxquels vous êtes invité.',
    'projects.new': 'Nouveau projet',
    'projects.all': 'Tous les espaces',
    'projects.personal': 'Personnel',
    'projects.emptyTitle': 'Aucun projet pour le moment',
    'projects.emptyDesc': 'Choisissez un modèle et nous préparerons votre dépôt privé.',
    'checklist.title': 'Liste de mise en route',
    'checklist.desc': 'Suivez vos étapes de lancement, du clonage à la mise en production.',
    'checklist.cloned': 'Cloner votre dépôt privé en local',
    'checklist.env': 'Copier .env.example et ajouter les identifiants requis',
    'checklist.team': 'Inviter des collaborateurs ou associer un espace d’équipe',
    'checklist.deployed': 'Déployer via Vercel, Netlify, Render ou Cloudflare',
    'checklist.verified': 'Vérifier les contrôles de santé et le routage du domaine',
    'account.title': 'Compte & sécurité',
    'account.tabSecurity': 'Profil & sécurité',
    'account.tabPrivacy': 'Confidentialité & POPIA',
    'account.tabDeveloper': 'Clés API & parrainage',
    'account.tabPush': 'Mobile & notifications',
    'account.scopes': 'Portées',
    'account.logs': 'Journaux de livraison',
    'account.noDeliveries': 'Aucune tentative de livraison enregistrée pour le moment.',
    'common.view': 'Voir',
    'common.free': 'Gratuit au départ',
    'common.contactSales': 'Contacter les ventes',
    'common.save': 'Enregistrer',
    'common.cancel': 'Annuler',
    'common.close': 'Fermer',
    'common.delete': 'Supprimer',
    'common.loading': 'Chargement…',
    'common.dismiss': 'Fermer',
    'mfa.title': 'Double authentification',
    'mfa.subtitle': 'Saisissez le code à 6 chiffres de votre application d’authentification ou un code de récupération.',
    'mfa.verify': 'Vérifier et se connecter',
  },
};

const KEY = 'sl-locale';
const Ctx = createContext<{ locale: Locale; setLocale: (l: Locale) => void; t: (key: string, fallback?: string) => string } | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    try { const s = localStorage.getItem(KEY); if (s === 'af' || s === 'fr' || s === 'en') return s; } catch { /* ignore */ }
    return 'en';
  });
  const setLocale = (l: Locale) => {
    setLocaleState(l);
    try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
    document.documentElement.lang = l;
  };
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const value = useMemo(() => ({
    locale,
    setLocale,
    t: (key: string, fallback?: string) => DICT[locale][key] ?? DICT.en[key] ?? fallback ?? key,
  }), [locale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) return { locale: 'en' as Locale, setLocale: () => undefined, t: (k: string, f?: string) => DICT.en[k] ?? f ?? k };
  return v;
}

export function LocaleToggle({ onSelect }: { onSelect?: (l: Locale) => void }) {
  const { locale, setLocale } = useI18n();
  return (
    <label className="btn btn-ghost btn-sm mono" style={{ padding: '0 6px 0 8px', gap: 4, cursor: 'pointer' }} title="Select language">
      <Globe size={14} aria-hidden />
      <select
        aria-label="Language"
        value={locale}
        onChange={(e) => { const next = e.target.value as Locale; setLocale(next); onSelect?.(next); }}
        style={{ border: 0, background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 12, cursor: 'pointer', outline: 'none', paddingRight: 2 }}
      >
        {(Object.keys(LOCALE_LABELS) as Locale[]).map((code) => (
          <option key={code} value={code} style={{ color: 'var(--text)', background: 'var(--surface)' }}>{code.toUpperCase()}</option>
        ))}
      </select>
    </label>
  );
}
