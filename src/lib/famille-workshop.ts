import { z } from "zod";
import { newApelMember, newApelSession } from "./apel-session";

export const FAMILY_MAX = 20;
export const FAMILY_STORAGE_KEY = "egogramme_famille_v1";
export const FAMILY_DISCUSSIONS = [
  "Repensez à un moment où vous vous êtes sentis écoutés. Qu’a fait l’autre personne ?",
  "Quand vous avez besoin d’un coup de main à la maison, comment aimez-vous qu’on vous le propose ?",
  "Racontez un imprévu qui vous a fait rire ensemble.",
  "Quand vous choisissez une sortie, qu’est-ce qui aide chacun à donner son avis ?",
  "Quand vous n’êtes pas d’accord, qu’est-ce qui vous aide à reprendre la conversation ?",
  "Quelle petite chose aimeriez-vous essayer ensemble cette semaine ?",
];
export const newFamilySession = () => ({
  ...newApelSession(),
  members: ["Père", "Mère", "Enfant 1", "Enfant 2", "Enfant 3"].map((role, i) => ({
    ...newApelMember(role, `famille-${i}`), present: true,
  })),
});

const score = z.number().min(0).max(10);
export const familyBriefSchema = z.object({
  consent: z.literal(true),
  average: z.object({ PNr: score, PNf: score, A: score, EL: score, EAS: score, EAR: score }).strict(),
}).strict();
