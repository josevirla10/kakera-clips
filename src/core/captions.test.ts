import { describe, expect, it } from "vitest";
import { cueText, exportStates, ffconcatList, groupCues, replaceCueText, stateAt, type Word } from "./captions";

// Lo que devolvió whisper con la voz de prueba (en segundos)
const W = (text: string, start: number, end: number): Word => ({ text, start, end });
const words = [
  W("¿Qué", 0.07, 0.36), W("jugada", 0.36, 0.9), W("increíble?", 0.9, 2.11),
  W("Le", 2.11, 2.17), W("gané", 2.17, 2.39), W("a", 2.39, 2.45), W("los", 2.45, 2.56), W("cuatro", 2.56, 2.91),
  W("en", 2.91, 3.02), W("la", 3.02, 3.13), W("final.", 3.13, 3.42),
];

describe("groupCues", () => {
  it("karaoke: corta por fin de oración y por número de palabras", () => {
    const cues = groupCues(words, { mode: "karaoke", maxWords: 3 });
    expect(cues.map((c) => cueText(words, c))).toEqual(["¿Qué jugada increíble?", "Le gané a", "los cuatro en", "la final."]);
  });
  it("palabra a palabra: una por frase", () => {
    expect(groupCues(words, { mode: "word", maxWords: 9 })).toHaveLength(words.length);
  });
  it("una pausa larga corta la frase", () => {
    const ws = [W("hola", 0, 0.3), W("chat", 2, 2.3)];
    expect(groupCues(ws, { mode: "karaoke", maxWords: 5 })).toHaveLength(2);
  });
  it("respeta el máximo de caracteres", () => {
    const ws = [W("palabralarguísima", 0, 1), W("otrapalabralarga", 1, 2)];
    expect(groupCues(ws, { mode: "karaoke", maxWords: 5, maxChars: 20 })).toHaveLength(2);
  });
});

describe("stateAt", () => {
  const cues = groupCues(words, { mode: "karaoke", maxWords: 3 });
  it("resalta la palabra que suena", () => {
    expect(stateAt(words, cues, 0.5, "karaoke")).toEqual({ cue: 0, word: 1 }); // "jugada"
    expect(stateAt(words, cues, 2.2, "karaoke")).toEqual({ cue: 1, word: 4 }); // "gané"
  });
  it("antes de hablar y mucho después no hay subtítulo", () => {
    expect(stateAt(words, cues, 0.0, "karaoke")).toBeNull();
    expect(stateAt(words, cues, 10, "karaoke")).toBeNull();
  });
  it("modo frases no resalta palabras", () => {
    expect(stateAt(words, groupCues(words, { mode: "phrase", maxWords: 8 }), 0.5, "phrase")).toEqual({ cue: 0, word: -1 });
  });
});

describe("exportStates", () => {
  const cues = groupCues(words, { mode: "karaoke", maxWords: 3 });
  it("cubre el clip entero sin huecos ni solapes, relativo al inicio", () => {
    const st = exportStates(words, cues, "karaoke", 0, 4);
    expect(st[0].start).toBe(0);
    expect(st[st.length - 1].end).toBeCloseTo(4);
    for (let i = 1; i < st.length; i++) expect(st[i].start).toBeCloseTo(st[i - 1].end);
    // Un estado por palabra resaltada + huecos sin subtítulo
    expect(st.filter((s) => s.state).length).toBe(words.length);
  });
  it("recorta al tramo del clip y desplaza los tiempos", () => {
    const st = exportStates(words, cues, "karaoke", 2, 3);
    expect(st[0].start).toBe(0);
    expect(st[st.length - 1].end).toBeCloseTo(1);
    expect(st.every((s) => s.end <= 1 + 1e-9)).toBe(true);
  });
});

describe("replaceCueText", () => {
  it("corrige una frase repartiendo su duración", () => {
    const cues = groupCues(words, { mode: "karaoke", maxWords: 3 });
    const fixed = replaceCueText(words, cues[1], "Les gané a todos");
    const c = groupCues(fixed, { mode: "karaoke", maxWords: 9 });
    expect(fixed.slice(3, 7).map((w) => w.text)).toEqual(["Les", "gané", "a", "todos"]);
    expect(fixed[3].start).toBeCloseTo(2.11);
    expect(fixed[6].end).toBeCloseTo(2.45);
    expect(c.length).toBeGreaterThan(0);
  });
  it("texto vacío borra la frase", () => {
    const cues = groupCues(words, { mode: "karaoke", maxWords: 3 });
    expect(replaceCueText(words, cues[0], "  ")).toHaveLength(words.length - 3);
  });
});

describe("ffconcatList", () => {
  it("rutas de Windows con barras normales, comillas escapadas y última imagen repetida", () => {
    const txt = ffconcatList([{ file: String.raw`C:\temp\a.png`, duration: 0.5 }, { file: String.raw`C:\it's\b.png`, duration: 1 }]);
    expect(txt.split("\n")).toEqual([
      "ffconcat version 1.0",
      "file 'C:/temp/a.png'", "duration 0.500",
      String.raw`file 'C:/it'\''s/b.png'`, "duration 1.000",
      String.raw`file 'C:/it'\''s/b.png'`, "",
    ]);
  });
});
