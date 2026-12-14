import { tiles } from '../../scripts/lib/icons.mjs';

const ORCA = { bg: '#101014', dot: '#ffffff' };

export function build({ images }) {
  tiles(images, {
    plugin: [72, ORCA],
    category: [28, ORCA],
    action: [20, ORCA],
    key: [72, { bg: '#1b1b1f', dot: '#5b5b66' }],
    ticket: [20, { bg: '#5e6ad2', dot: '#ffffff' }],
    'ticket-key': [72, { bg: '#10261a', accent: '#2fbf71', dot: '#2fbf71' }],
  });
}
