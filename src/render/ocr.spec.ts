import { cleanOcrText, MAX_OCR_BLOCKS, MAX_OCR_PDF_PAGES, normalizeOcrBlocks, placeOcrBlocks, scannedPageOcrPlan } from "./ocr";

describe("extraction de texte d'image (OCR)", () => {
  it("nettoie le texte lu sans rien inventer", () => {
    expect(cleanOcrText("  Riz   local\n25 kg ")).toBe("Riz local 25 kg");
    expect(cleanOcrText(42)).toBe("");
    expect(cleanOcrText("x".repeat(600))).toHaveLength(500);
  });

  it("normalise en fractions, écarte vides, hors image et doublons", () => {
    const blocks = normalizeOcrBlocks(
      [
        { rawValue: "Boutique", boundingBox: { x: 100, y: 50, width: 400, height: 80 } },
        { rawValue: "Boutique", boundingBox: { x: 102, y: 52, width: 400, height: 80 } },
        { rawValue: "   ", boundingBox: { x: 0, y: 0, width: 10, height: 10 } },
        { rawValue: "Hors cadre", boundingBox: { x: 2000, y: 0, width: 100, height: 50 } },
        { rawValue: "Sans boîte", boundingBox: null },
        { rawValue: "Prix cassé", boundingBox: { x: Number.NaN, y: 0, width: 10, height: 10 } },
      ],
      1000,
      500,
    );
    expect(blocks).toEqual([{ text: "Boutique", x: 0.1, y: 0.1, width: 0.4, height: 0.16 }]);
  });

  it("ordonne en lignes de lecture, de haut en bas puis de gauche à droite", () => {
    const blocks = normalizeOcrBlocks(
      [
        { rawValue: "droite", boundingBox: { x: 600, y: 105, width: 200, height: 40 } },
        { rawValue: "bas", boundingBox: { x: 100, y: 300, width: 200, height: 40 } },
        { rawValue: "gauche", boundingBox: { x: 100, y: 100, width: 200, height: 40 } },
      ],
      1000,
      500,
    );
    expect(blocks.map((block) => block.text)).toEqual(["gauche", "droite", "bas"]);
  });

  it("borne le nombre de blocs et le total de caractères", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({
      rawValue: `ligne ${i}`,
      boundingBox: { x: 0, y: i * 10, width: 100, height: 8 },
    }));
    expect(normalizeOcrBlocks(many, 1000, 1000)).toHaveLength(MAX_OCR_BLOCKS);
    expect(normalizeOcrBlocks(many, 0, 1000)).toEqual([]);
  });

  it("pose un bloc à sa place sur une image contain", () => {
    const [placement] = placeOcrBlocks([{ text: "Riz", x: 0.25, y: 0.5, width: 0.5, height: 0.1 }], {
      x: 0,
      y: 0,
      width: 400,
      height: 400,
      fit: "contain",
      naturalWidth: 1000,
      naturalHeight: 500,
    });
    // Image affichée 400x200 centrée : le bloc tombe à x 100, y 200.
    expect(placement.x).toBeCloseTo(100);
    expect(placement.y).toBeCloseTo(200);
    expect(placement.width).toBeCloseTo(200);
    expect(placement.fontSize).toBeCloseTo(16.4);
    expect(placement.rotation).toBe(0);
  });

  it("respecte recadrage, cadrage cover et écarte le hors visible", () => {
    const placements = placeOcrBlocks(
      [
        { text: "visible", x: 0.5, y: 0.25, width: 0.25, height: 0.1 },
        { text: "recadré", x: 0.05, y: 0.05, width: 0.1, height: 0.1 },
      ],
      {
        x: 10,
        y: 20,
        width: 200,
        height: 200,
        fit: "cover",
        naturalWidth: 1000,
        naturalHeight: 1000,
        crop: { x: 0.5, y: 0, width: 0.5, height: 1 },
      },
    );
    expect(placements).toHaveLength(1);
    expect(placements[0].text).toBe("visible");
    expect(placements[0].x).toBeGreaterThanOrEqual(10);
  });

  it("suit la rotation de l'image et borne le corps de texte", () => {
    const [placement] = placeOcrBlocks([{ text: "Tourné", x: 0.4, y: 0.1, width: 0.2, height: 0.9 }], {
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      rotation: 90,
      fit: "contain",
      naturalWidth: 100,
      naturalHeight: 100,
    });
    expect(placement.rotation).toBe(90);
    expect(placement.fontSize).toBeLessThanOrEqual(400);
    expect(placement.x).toBeCloseTo(70);
    expect(placement.y).toBeCloseTo(10);
  });

  it("repère les pages PDF scannées et choisit la plus grande image", () => {
    const plan = scannedPageOcrPlan([
      { elements: [
        { id: "petite", type: "image", width: 80, height: 80 },
        { id: "scan", type: "image", width: 800, height: 1100 },
        { id: "cachee", type: "image", hidden: true, width: 900, height: 1200 },
      ]},
      { elements: [
        { id: "texte", type: "text", width: 400, height: 40 },
        { id: "photo", type: "image", width: 800, height: 1100 },
      ]},
      { elements: [{ id: "forme", type: "shape", width: 800, height: 1100 }] },
      { elements: [{ id: "nulle", type: "image", width: 0, height: 1100 }] },
    ]);
    expect(plan).toEqual({ targets: [{ pageIndex: 0, imageId: "scan" }], skippedPages: 0 });
  });

  it("borne les pages scannées lues par import et compte le surplus", () => {
    const pages = Array.from({ length: MAX_OCR_PDF_PAGES + 3 }, (_, i) => ({
      elements: [{ id: `scan-${i}`, type: "image", width: 800, height: 1100 }],
    }));
    const plan = scannedPageOcrPlan(pages);
    expect(plan.targets).toHaveLength(MAX_OCR_PDF_PAGES);
    expect(plan.skippedPages).toBe(3);
    expect(scannedPageOcrPlan(pages, 2).targets).toHaveLength(2);
    expect(scannedPageOcrPlan(pages, 999).targets).toHaveLength(MAX_OCR_PDF_PAGES);
    expect(scannedPageOcrPlan([])).toEqual({ targets: [], skippedPages: 0 });
  });
});
