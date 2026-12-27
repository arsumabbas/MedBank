/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const PWA_MANIFEST = {
  id: '/',
  name: 'StepFlow',
  short_name: 'StepFlow',
  description:
    'High-yield medical QBank exam simulator with offline SQLite support, timed and tutor modes, lab values, and performance analytics.',
  lang: 'en',
  dir: 'ltr' as const,
  theme_color: '#1963b3',
  background_color: '#eef3f8',
  display: 'standalone' as const,
  display_override: ['standalone', 'minimal-ui'] as ('standalone' | 'minimal-ui')[],
  orientation: 'any' as const,
  start_url: '/stepflow',
  scope: '/',
  prefer_related_applications: false,
  launch_handler: {
    client_mode: 'focus-existing' as const,
  },
  categories: ['education', 'medical'],
  icons: [
    {
      src: '/pwa-192x192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/pwa-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/pwa-maskable-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
  screenshots: [
    {
      src: '/screenshots/mobile-exam.jpg',
      sizes: '768x1376',
      type: 'image/jpeg',
      form_factor: 'narrow' as const,
      label: 'Tutor and timed USMLE exam block simulator',
    },
    {
      src: '/screenshots/desktop-dashboard.jpg',
      sizes: '1376x768',
      type: 'image/jpeg',
      form_factor: 'wide' as const,
      label: 'Performance analytics dashboard and offline QBank vault',
    },
  ],
  shortcuts: [
    {
      name: 'Create Test',
      short_name: 'New Test',
      description: 'Start a timed or tutor mode practice block',
      url: '/?view=create',
      icons: [
        {
          src: '/pwa-192x192.png',
          sizes: '192x192',
          type: 'image/png',
        },
      ],
    },
    {
      name: 'QBank Vault',
      short_name: 'Vault',
      description: 'Manage offline SQLite QBank databases',
      url: '/?view=vault',
      icons: [
        {
          src: '/pwa-192x192.png',
          sizes: '192x192',
          type: 'image/png',
        },
      ],
    },
    {
      name: 'Activate Serial',
      short_name: 'Activate',
      description: 'Redeem your subscription serial number',
      url: '/activate',
      icons: [
        {
          src: '/pwa-192x192.png',
          sizes: '192x192',
          type: 'image/png',
        },
      ],
    },
  ],
};
