import { defineAppConfig } from '@/infrastructure/config/app-config.schema';

/**
 * THE configuration object for this product. Each NIB product built on AppCore
 * edits only this file (plus env secrets) to change branding, layout, density,
 * navigation, i18n and feature flags. It is validated when the app starts.
 */
export const appConfig = defineAppConfig({
  app: {
    id: 'gebeya-web',
    name: 'Nibtera Gebeya',
    shortName: 'Gebeya',
    description: 'Buy now, pay later: loans, marketplace and collections',
    logo: '/brand/nib-logo.png',
    tagline: 'Nib International Bank',
    homePath: '/admin',
    loginPath: '/login',
    links: {
      privacyPolicy: 'https://nibbanksc.com/privacy', // same links as NIB IB; confirm before launch
      // Self-service reset by e-mailed link. Remove to send users to the help desk instead.
      forgotPassword: '/forgot-password',
      social: [
        { network: 'facebook', url: 'https://www.facebook.com/NibInternationalBank' },
        { network: 'x', url: 'https://twitter.com/nibinterbank' },
        { network: 'linkedin', url: 'https://www.linkedin.com/company/nib-international-bank' },
        { network: 'instagram', url: 'https://www.instagram.com/nibinternationalbank' },
        { network: 'telegram', url: 'https://t.me/nibinternationalbank' },
      ],
    },
  },
  environment: (process.env.NODE_ENV as 'development' | 'production' | 'test') ?? 'development',
  auth: {
    idleTimeoutMinutes: 15,
    idleWarningSeconds: 60,
    sessionMaxAgeHours: 8,
    refreshLeewaySeconds: 60,
    showSsoButton: true,
  },
  i18n: {
    locales: ['en', 'am'],
    defaultLocale: 'en',
    localeLabels: { en: 'English', am: 'አማርኛ' },
  },
  breadcrumbs: {
    enabled: true,
    placement: 'header', // or 'content' (above the page title)
    home: 'icon-label', // 'icon' | 'none'
    showSection: true, // Home › Administration › Users
    showIcons: true, // icon on every crumb (Home, section, page)
    separator: 'chevron', // 'slash' | 'dot'
    maxItems: 4,
  },
  ui: {
    forms: {
      surface: 'dialog', // 'drawer' opens every create/edit form as a side panel
      drawerSide: 'end',
      overrides: {
        // roles: 'drawer',             // per form id (see <FormSurface id="…">)
      },
      userChoice: true, // users may pick "modal" or "side panel" in Preferences
      closeOnOutsideClick: false, // protects unsaved input
      maxColumns: 2, // at most two fields per row in form modals / panels
    },
    search: {
      mode: 'submit', // 'submit': search on the button / Enter · 'live': while typing
      submitOnEnter: true,
      liveDelayMs: 350, // live mode only
      minLength: 0, // shortest query sent to the backend
    },
    loading: {
      variant: 'ring', // 'ring' | 'comet' | 'dots' | 'bars' | 'orbit' | 'pulse'
      tone: 'brand', // 'brand' (gradient) | 'primary' | 'current' | 'muted'
      delayMs: 150, // fast responses never flash a loader
      minDurationMs: 400, // a shown loader never flickers
      routeProgress: true, // top progress bar during page navigation
    },
    controls: {
      button: 'solid', // 'solid' | 'soft' | 'outline' | 'elevated'
      field: 'outline', // 'outline' | 'filled' | 'underline'
    },
    pagination: {
      pageSize: 20, // rows per page unless the list or the URL says otherwise
      pageSizeOptions: [10, 20, 50, 100], // choices in the rows-per-page select
      maxPageSize: 100, // largest page a URL may ask for (backend limit)
      showPageSize: true,
      showFirstLast: true, // jump-to-first / jump-to-last buttons
      siblings: 1, // page numbers on each side of the current page
    },
    tables: {
      // Master–detail rows (<DataTable expansion>); a table can override each of these.
      expansion: {
        mode: 'multiple', // 'single': opening a row closes the others
        expandAll: true, // header button to expand / collapse the whole page
        expandOnRowClick: false, // true: click anywhere on a row to toggle it
      },
    },
  },
  features: {
    auditLog: true,
    /**
     * AppCore's maker–checker workspace. Gebeya keeps its own approval screens
     * (Approvals, Reversal / Payment / Repayment / Merchants approvals).
     */
    approvals: false,
    /** Dashboard "Operations insights" (chart & widget kit with sample data). */
    dashboardInsights: false,
    /** The moved Gebeya screens are designed for the light palette only. */
    darkMode: false,
    /** Components page: every option of the shared components, live (a developer reference). */
    componentGallery: false,
    /**
     * Dashboard catalogue (/dashboards/<id>, sample data). Switch on what a
     * product needs: the menu entry, the page and its API route all appear.
     */
    'dashboards.crm': false,
    'dashboards.ecommerce': false,
    'dashboards.analytics': false,
    'dashboards.finance': false,
    'dashboards.logistics': false,
    'dashboards.support': false,
    'dashboards.academy': false,
    'dashboards.hr': false,
  },
  theme: {
    colors: { primary: '#FEB914', secondary: '#8B4E20' },
    radius: 'slight',
    density: 'default',
    elevation: 'subtle',
    layout: 'vertical',
    sidebar: { width: 260, collapsedWidth: 56, collapsible: true, defaultCollapsed: false },
    // Horizontal layout: each labelled navigation section is a dropdown
    // (override per section with `topNav: 'dropdown' | 'inline'`).
    topNav: {
      grouping: 'sections', // or 'flat': every page as a link in the bar
      inlineSingleItem: true, // a section with one visible page shows as a plain link
      openOnHover: true, // false = open on click only
      showIcons: true,
      showDescriptions: true, // uses each item's descriptionKey
    },
    mode: 'light', // default colour mode: 'light' | 'dark' | 'system'
  },
  navigation: [
    // ── Gebeya (gebeya/src/lib/menu-items.ts) ──────────────────────────────────
    {
      id: 'gebeya-overview',
      labelKey: 'gebeya.nav.sections.overview',
      icon: 'LayoutDashboard',
      items: [
        {
          id: 'gebeya-dashboard',
          labelKey: 'gebeya.nav.dashboard',
          descriptionKey: 'gebeya.nav.descriptions.dashboard',
          href: '/admin/dashboard',
          icon: 'LayoutDashboard',
          permissions: ['dashboard:read'],
        },
        {
          id: 'gebeya-reports',
          labelKey: 'gebeya.nav.reports',
          descriptionKey: 'gebeya.nav.descriptions.reports',
          href: '/admin/reports',
          icon: 'FileText',
          permissions: ['reports:read'],
        },
      ],
    },
    {
      id: 'gebeya-loans',
      labelKey: 'gebeya.nav.sections.loans',
      icon: 'HandCoins',
      items: [
        {
          id: 'gebeya-approvals',
          labelKey: 'gebeya.nav.approvals',
          descriptionKey: 'gebeya.nav.descriptions.approvals',
          href: '/admin/approvals',
          icon: 'SquareCheckBig',
          permissions: ['approvals:read'],
        },
        {
          id: 'gebeya-reversals',
          labelKey: 'gebeya.nav.reversals',
          descriptionKey: 'gebeya.nav.descriptions.reversals',
          href: '/admin/reversals',
          icon: 'FolderArchive',
          permissions: ['reversals:read'],
        },
        {
          id: 'gebeya-reversalApproval',
          labelKey: 'gebeya.nav.reversalApproval',
          descriptionKey: 'gebeya.nav.descriptions.reversalApproval',
          href: '/admin/reversal-approvals',
          icon: 'SquareCheckBig',
          permissions: ['reversal-approval:read'],
        },
        {
          id: 'gebeya-pendingPayments',
          labelKey: 'gebeya.nav.pendingPayments',
          descriptionKey: 'gebeya.nav.descriptions.pendingPayments',
          href: '/admin/pending-payments',
          icon: 'Download',
          permissions: ['pending-payments:read'],
        },
        {
          id: 'gebeya-paymentApprovals',
          labelKey: 'gebeya.nav.paymentApprovals',
          descriptionKey: 'gebeya.nav.descriptions.paymentApprovals',
          href: '/admin/pending-payment-approvals',
          icon: 'SquareCheckBig',
          permissions: ['payment-approvals:read'],
        },
        {
          id: 'gebeya-manualRepayment',
          labelKey: 'gebeya.nav.manualRepayment',
          descriptionKey: 'gebeya.nav.descriptions.manualRepayment',
          href: '/admin/manual-repayment',
          icon: 'HandCoins',
          permissions: ['manual-repayment:read'],
        },
        {
          id: 'gebeya-repaymentApprovals',
          labelKey: 'gebeya.nav.repaymentApprovals',
          descriptionKey: 'gebeya.nav.descriptions.repaymentApprovals',
          href: '/admin/manual-repayment-approvals',
          icon: 'ClipboardCheck',
          permissions: ['repayment-approvals:read'],
        },
        {
          id: 'gebeya-npl',
          labelKey: 'gebeya.nav.npl',
          descriptionKey: 'gebeya.nav.descriptions.npl',
          href: '/admin/npl',
          icon: 'BadgeAlert',
          permissions: ['npl:read'],
        },
        {
          id: 'gebeya-nplCollection',
          labelKey: 'gebeya.nav.nplCollection',
          descriptionKey: 'gebeya.nav.descriptions.nplCollection',
          href: '/admin/npl-collection',
          icon: 'Banknote',
          permissions: ['npl-collection:read'],
        },
        {
          id: 'gebeya-smsManagement',
          labelKey: 'gebeya.nav.smsManagement',
          descriptionKey: 'gebeya.nav.descriptions.smsManagement',
          href: '/admin/sms-management',
          icon: 'MessageSquare',
          permissions: ['sms-management:read'],
        },
        {
          id: 'gebeya-affiliates',
          labelKey: 'gebeya.nav.affiliates',
          descriptionKey: 'gebeya.nav.descriptions.affiliates',
          href: '/admin/affiliates',
          icon: 'Handshake',
          permissions: ['affiliates:read', 'points:read'],
        },
      ],
    },
    {
      id: 'gebeya-marketplace',
      labelKey: 'gebeya.nav.sections.marketplace',
      icon: 'Store',
      items: [
        {
          id: 'gebeya-merchantDashboard',
          labelKey: 'gebeya.nav.merchantDashboard',
          descriptionKey: 'gebeya.nav.descriptions.merchantDashboard',
          href: '/admin/merchant-dashboard',
          icon: 'LayoutDashboard',
          permissions: ['merchant-dashboard:read'],
        },
        {
          id: 'gebeya-branch',
          labelKey: 'gebeya.nav.branch',
          descriptionKey: 'gebeya.nav.descriptions.branch',
          href: '/admin/branch',
          icon: 'Building2',
          permissions: ['branch:read'],
        },
        {
          id: 'gebeya-districts',
          labelKey: 'gebeya.nav.districts',
          descriptionKey: 'gebeya.nav.descriptions.districts',
          href: '/admin/districts',
          icon: 'MapPin',
          permissions: ['branch:read'],
        },
        {
          id: 'gebeya-merchants',
          labelKey: 'gebeya.nav.merchants',
          descriptionKey: 'gebeya.nav.descriptions.merchants',
          icon: 'Store',
          permissions: ['merchants:read'],
          children: [
            {
              id: 'gebeya-items',
              labelKey: 'gebeya.nav.items',
              descriptionKey: 'gebeya.nav.descriptions.items',
              href: '/admin/merchants',
              icon: 'Package',
              permissions: ['merchants:read'],
              matchPrefix: false,
            },
            {
              id: 'gebeya-orders',
              labelKey: 'gebeya.nav.orders',
              descriptionKey: 'gebeya.nav.descriptions.orders',
              href: '/admin/merchants/orders',
              icon: 'ClipboardList',
              permissions: ['merchants:read'],
            },
            {
              id: 'gebeya-inventory',
              labelKey: 'gebeya.nav.inventory',
              descriptionKey: 'gebeya.nav.descriptions.inventory',
              href: '/admin/merchants/inventory',
              icon: 'Warehouse',
              permissions: ['merchants:read'],
            },
            {
              id: 'gebeya-location',
              labelKey: 'gebeya.nav.location',
              descriptionKey: 'gebeya.nav.descriptions.location',
              href: '/admin/merchants/locations',
              icon: 'MapPin',
              permissions: ['merchants:read'],
            },
          ],
        },
        {
          // Bank discounts (the discounts flag) and merchants' own (the merchants flag).
          id: 'gebeya-discounts',
          labelKey: 'gebeya.nav.discounts',
          descriptionKey: 'gebeya.nav.descriptions.discounts',
          href: '/admin/discounts',
          icon: 'ReceiptText',
          permissions: ['merchants:read', 'discounts:read'],
        },
        {
          // What the bank owes merchants for its discounts, and the settlements paying it.
          id: 'gebeya-discountSettlements',
          labelKey: 'gebeya.nav.discountSettlements',
          descriptionKey: 'gebeya.nav.descriptions.discountSettlements',
          href: '/admin/discount-settlements',
          icon: 'Wallet',
          permissions: ['discount-settlements:read'],
        },
        {
          // What NIB owes merchants for YagoutPay payments, and the payouts paying it.
          id: 'gebeya-merchantPayouts',
          labelKey: 'gebeya.nav.merchantPayouts',
          descriptionKey: 'gebeya.nav.descriptions.merchantPayouts',
          href: '/admin/merchant-payouts',
          icon: 'HandCoins',
          permissions: ['merchant-payouts:read'],
        },
        {
          // Merchant self-registration: the review queue and its form and criteria.
          id: 'gebeya-merchantApplications',
          labelKey: 'gebeya.nav.merchantApplications',
          descriptionKey: 'gebeya.nav.descriptions.merchantApplications',
          href: '/admin/merchant-applications',
          icon: 'ClipboardPen',
          permissions: ['merchant-applications:read'],
        },
        {
          id: 'gebeya-merchantRegistration',
          labelKey: 'gebeya.nav.merchantRegistration',
          descriptionKey: 'gebeya.nav.descriptions.merchantRegistration',
          href: '/admin/merchant-registration',
          icon: 'ListChecks',
          permissions: ['merchant-registration:read'],
        },
        {
          id: 'gebeya-merchantsApprovals',
          labelKey: 'gebeya.nav.merchantsApprovals',
          descriptionKey: 'gebeya.nav.descriptions.merchantsApprovals',
          href: '/admin/merchants-approvals',
          icon: 'SquareCheckBig',
          permissions: ['merchants-approvals:read'],
        },
      ],
    },
    {
      id: 'gebeya-configuration',
      labelKey: 'gebeya.nav.sections.configuration',
      icon: 'Settings',
      // Access Control moved into Administration › Users and Roles & permissions
      // (opened by the role's access-control flags; /admin/access-control redirects);
      // Audit Logs into Governance › Audit (the audit-logs flag; /admin/audit-logs redirects).
      items: [
        {
          id: 'gebeya-scoringEngine',
          labelKey: 'gebeya.nav.scoringEngine',
          descriptionKey: 'gebeya.nav.descriptions.scoringEngine',
          href: '/admin/credit-score-engine',
          icon: 'FileCog',
          permissions: ['scoring-engine:read'],
        },
        {
          id: 'gebeya-tax',
          labelKey: 'gebeya.nav.tax',
          descriptionKey: 'gebeya.nav.descriptions.tax',
          href: '/admin/tax',
          icon: 'Landmark',
          permissions: ['tax:read'],
        },
        {
          id: 'gebeya-settings',
          labelKey: 'gebeya.nav.settings',
          descriptionKey: 'gebeya.nav.descriptions.settings',
          href: '/admin/settings',
          icon: 'Settings',
          permissions: ['settings:read'],
        },
        {
          id: 'gebeya-disbursementControl',
          labelKey: 'gebeya.nav.disbursementControl',
          descriptionKey: 'gebeya.nav.descriptions.disbursementControl',
          href: '/admin/disbursement-control',
          icon: 'Ban',
          permissions: ['disbursement-control:read'],
        },
      ],
    },
    // ── AppCore system pages (users, roles, settings, audit trail, …) ────────
    {
      id: 'dashboards',
      labelKey: 'dashboards.nav.section',
      icon: 'LayoutGrid',
      // One entry per catalogue dashboard (features/dashboards/registry.ts); each
      // shows only when its feature flag is on (all off for Gebeya: sample data).
      items: (
        [
          ['crm', 'Handshake'],
          ['ecommerce', 'ShoppingCart'],
          ['analytics', 'ChartLine'],
          ['finance', 'Landmark'],
          ['logistics', 'Truck'],
          ['support', 'Headset'],
          ['academy', 'GraduationCap'],
          ['hr', 'IdCard'],
        ] as const
      ).map(([id, icon]) => ({
        id: `dashboards-${id}`,
        labelKey: `dashboards.catalogue.${id}.title`,
        descriptionKey: `dashboards.catalogue.${id}.description`,
        href: `/dashboards/${id}`,
        icon,
        feature: `dashboards.${id}`,
      })),
    },
    {
      id: 'administration',
      labelKey: 'nav.sections.administration',
      icon: 'Building2',
      items: [
        {
          id: 'overview',
          labelKey: 'nav.dashboard',
          descriptionKey: 'nav.descriptions.dashboard',
          href: '/overview',
          icon: 'LayoutDashboard',
          permissions: ['users:read'],
        },
        {
          id: 'users',
          labelKey: 'nav.users',
          descriptionKey: 'nav.descriptions.users',
          href: '/users',
          icon: 'Users',
          permissions: ['users:read'],
        },
        {
          id: 'roles',
          labelKey: 'nav.roles',
          descriptionKey: 'nav.descriptions.roles',
          href: '/roles',
          icon: 'ShieldCheck',
          permissions: ['roles:read'],
        },
        {
          id: 'reference-data',
          labelKey: 'nav.referenceData',
          descriptionKey: 'nav.descriptions.referenceData',
          href: '/reference-data',
          icon: 'Database',
          permissions: ['reference-data:read'],
        },
        {
          id: 'settings',
          labelKey: 'nav.settings',
          descriptionKey: 'nav.descriptions.settings',
          href: '/settings',
          icon: 'Settings',
          permissions: ['settings:read'],
        },
        // appcore:nav (feature generator inserts new items above this line)
      ],
    },
    {
      id: 'governance',
      labelKey: 'nav.sections.governance',
      icon: 'Scale',
      items: [
        {
          id: 'audit',
          labelKey: 'nav.audit',
          descriptionKey: 'nav.descriptions.audit',
          href: '/audit',
          icon: 'ScrollText',
          permissions: ['audit:read'],
          feature: 'auditLog',
        },
        {
          id: 'compliance',
          labelKey: 'nav.compliance',
          descriptionKey: 'nav.descriptions.compliance',
          href: '/compliance',
          icon: 'ShieldCheck',
          permissions: ['compliance:read'],
        },
      ],
    },
    {
      id: 'developer',
      labelKey: 'nav.sections.developer',
      icon: 'Component',
      items: [
        {
          id: 'components',
          labelKey: 'nav.components',
          descriptionKey: 'nav.descriptions.components',
          href: '/components',
          icon: 'Component',
          feature: 'componentGallery',
        },
      ],
    },
    {
      id: 'account',
      labelKey: 'nav.sections.account',
      icon: 'UserCog',
      items: [
        {
          id: 'notifications',
          labelKey: 'nav.notifications',
          descriptionKey: 'nav.descriptions.notifications',
          href: '/notifications',
          icon: 'Bell',
        },
        {
          id: 'profile',
          labelKey: 'nav.profile',
          descriptionKey: 'nav.descriptions.profile',
          href: '/profile',
          icon: 'UserRound',
        },
      ],
    },
  ],
});
