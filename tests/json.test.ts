import { describe, expect, it } from 'vitest';
import { messageText, parseModelJson } from '../api/_lib/json';
import { normalize } from '../api/_lib/prompts';

const QCM = {
  qcm: [{ question: 'Quel pigment est vert ?', choix: ['La chlorophylle', "L'oxygène", "L'eau"], bonne_reponse: 0 }],
  questions: [{ question: 'Que capte la chlorophylle ?', reponse: "L'énergie lumineuse." }],
};
const txt = JSON.stringify(QCM, null, 2);

describe('lecture du JSON de l’IA', () => {
  it('JSON simple', () => expect(parseModelJson(txt)).toEqual(QCM));
  it('bloc ```json', () => expect(parseModelJson('```json\n' + txt + '\n```')).toEqual(QCM));
  it('texte autour', () => expect(parseModelJson('Voici les questions :\n' + txt + '\nBon travail !')).toEqual(QCM));
  it('virgules finales', () => expect(parseModelJson('{"mots_cles": ["a", "b",],}')).toEqual({ mots_cles: ['a', 'b'] }));
  it('réponse coupée : garde les questions complètes', () => {
    const cut = txt.slice(0, txt.indexOf('Que capte') + 5);
    const v = normalize('qcm', parseModelJson(cut)) as typeof QCM;
    expect(v.qcm).toHaveLength(1);
    expect(v.qcm[0].choix).toHaveLength(3);
  });
  it('accolades dans les chaînes', () => expect(parseModelJson('{"texte": "a } b { c"}')).toEqual({ texte: 'a } b { c' }));
  it('rien de lisible', () => expect(parseModelJson('Désolé, je ne peux pas.')).toBeNull());
  it('contenu en morceaux (modèles avec réflexion)', () => {
    const content = [
      { type: 'thinking', thinking: [{ type: 'text', text: 'Je réfléchis {pas du json}' }] },
      { type: 'text', text: txt },
    ];
    expect(parseModelJson(messageText(content))).toEqual(QCM);
  });
});

import { buildPrompt, frTypo } from '../api/_lib/prompts';

describe('prompts et typographie', () => {
  it('typographie française', () => {
    expect(frTypo('quel est le pigment vert ?', 'question')).toBe('Quel est le pigment vert\u00a0?');
    expect(frTypo('Pourquoi la plante a-t-elle besoin de lumière', 'question')).toBe('Pourquoi la plante a-t-elle besoin de lumière\u00a0?');
    expect(frTypo('Cite deux besoins de la plante', 'question')).toBe('Cite deux besoins de la plante.');
    expect(frTypo('la chlorophylle.', 'none')).toBe('La chlorophylle');
    expect(frTypo('Il dit : «oui»')).toBe('Il dit\u00a0: «\u00a0oui\u00a0»');
  });
  it('le prompt QCM contient le niveau, les règles et les exemples', () => {
    const p = buildPrompt({ kind: 'qcm', text: 'Un texte de cours assez long.', options: { niveau: 'CM2', nbQcm: 4, nbQuestions: 2 } });
    expect(p.user).toContain('élève de CM2');
    expect(p.user).toContain('4 questions à choix multiple');
    expect(p.user).toContain('Exemples de bonnes formulations');
    expect(p.user).toContain('15 mots au plus');
  });
});
