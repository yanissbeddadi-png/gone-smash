'use client';

import { Kbd } from '@/components/ui/misc';
import { Modal } from '@/components/ui/modal';

const groups: { title: string; items: [string[], string][] }[] = [
  {
    title: 'Navigation',
    items: [
      [['N'], 'Nouvelle analyse'],
      [['G'], 'Tableau de bord'],
      [['A'], 'Assistant'],
      [['?'], 'Afficher les raccourcis'],
    ],
  },
  {
    title: 'Lecture (rapport, studio)',
    items: [
      [['Espace'], 'Lecture / pause'],
      [['←', '→'], 'Reculer / avancer de 5 s'],
      [['⇧', '←/→'], 'Section précédente / suivante'],
      [['M'], 'Couper / rétablir le son'],
      [['L'], 'Boucler la sélection'],
      [['Échap'], 'Effacer la sélection'],
      [['+', '−'], 'Zoom avant / arrière (studio)'],
    ],
  },
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Raccourcis clavier">
      <div className="space-y-5">
        {groups.map((g) => (
          <div key={g.title}>
            <h3 className="mb-2 text-2xs font-semibold uppercase tracking-wider text-fg-faint">{g.title}</h3>
            <ul className="space-y-1.5">
              {g.items.map(([keys, label]) => (
                <li key={label} className="flex items-center justify-between text-sm">
                  <span className="text-fg-muted">{label}</span>
                  <span className="flex gap-1">
                    {keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Modal>
  );
}
