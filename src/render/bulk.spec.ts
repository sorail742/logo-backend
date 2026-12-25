import { applyBulkRow, bulkImageUrl, bulkLinkUrl, bulkNameMarker, bulkPlaceholders, parseBulkTable } from "./bulk";

describe("création en masse", () => {
  it("lit un tableau point-virgule, format courant des tableurs en français", () => {
    const result = parseBulkTable("nom;prix\nRiz local 25 kg;280 000 GNF\nHuile rouge 5 L;95 000 GNF");
    expect(result.error).toBeNull();
    expect(result.table?.delimiter).toBe(";");
    expect(result.table?.columns).toEqual(["nom", "prix"]);
    expect(result.table?.rows).toEqual([
      { nom: "Riz local 25 kg", prix: "280 000 GNF" },
      { nom: "Huile rouge 5 L", prix: "95 000 GNF" },
    ]);
  });

  it("lit virgules, tabulations et champs entre guillemets", () => {
    const csv = parseBulkTable('name,note\n"Rice, local","said ""hello""\nthen left"');
    expect(csv.table?.rows[0]).toEqual({ name: "Rice, local", note: 'said "hello"\nthen left' });
    const tsv = parseBulkTable("nom\tprix\nSavon\t5 000 GNF");
    expect(tsv.table?.delimiter).toBe("\t");
    expect(tsv.table?.rows[0].prix).toBe("5 000 GNF");
  });

  it("remplit les marqueurs connus et laisse les inconnus visibles", () => {
    expect(bulkPlaceholders("{{nom}} à {{ prix }} chez {{nom}}")).toEqual(["nom", "prix"]);
    expect(applyBulkRow("{{nom}} : {{prix}} {{inconnu}}", { nom: "Riz", prix: "280 000 GNF" })).toBe(
      "Riz : 280 000 GNF {{inconnu}}",
    );
  });

  it("refuse les tableaux hors bornes ou ambigus", () => {
    expect(parseBulkTable("").error).toBe("empty");
    expect(parseBulkTable("nom;prix").error).toBe("noRows");
    expect(parseBulkTable("nom;nom\nA;B").error).toBe("duplicateColumn");
    expect(parseBulkTable(`nom\n${"x".repeat(501)}`).error).toBe("cellTooLong");
    const many = ["nom", ...Array.from({ length: 101 }, (_, i) => `Produit ${i}`)].join("\n");
    expect(parseBulkTable(many).error).toBe("tooManyRows");
  });

  it("complète les cellules manquantes par du vide, jamais par une invention", () => {
    const result = parseBulkTable("nom;prix;ville\nRiz;280 000 GNF");
    expect(result.table?.rows[0]).toEqual({ nom: "Riz", prix: "280 000 GNF", ville: "" });
  });

  it("connecte une colonne image : adresse publique http(s) seulement, jamais d'identifiants", () => {
    expect(bulkImageUrl("https://cdn.exemple.gn/photo.jpg")).toBe("https://cdn.exemple.gn/photo.jpg");
    expect(bulkImageUrl(" http://exemple.gn/a.png ")).toBe("http://exemple.gn/a.png");
    expect(bulkImageUrl("javascript:alert(1)")).toBeNull();
    expect(bulkImageUrl("data:image/png;base64,AAAA")).toBeNull();
    expect(bulkImageUrl("https://user:secret@exemple.gn/a.png")).toBeNull();
    expect(bulkImageUrl("photo.jpg")).toBeNull();
    expect(bulkImageUrl("")).toBeNull();
    expect(bulkImageUrl(`https://exemple.gn/${"a".repeat(500)}`)).toBeNull();
  });

  it("connecte une colonne lien : même règle que le lien d'élément, wa.me normalisé", () => {
    expect(bulkLinkUrl("wa.me/224624284874")).toBe("https://wa.me/224624284874");
    expect(bulkLinkUrl("HTTPS://WA.ME/224624284874")).toBe("https://wa.me/224624284874");
    expect(bulkLinkUrl("https://boutique.exemple.gn/produit")).toBe("https://boutique.exemple.gn/produit");
    expect(bulkLinkUrl("javascript:alert(1)")).toBeNull();
    expect(bulkLinkUrl("pas un lien")).toBeNull();
  });

  it("propose la connexion depuis le marqueur porté par le nom de l'élément", () => {
    expect(bulkNameMarker("{{photo}}")).toBe("photo");
    expect(bulkNameMarker(" {{ lien }} ")).toBe("lien");
    expect(bulkNameMarker("Photo {{photo}}")).toBeNull();
    expect(bulkNameMarker("{{photo}} {{lien}}")).toBeNull();
    expect(bulkNameMarker(undefined)).toBeNull();
    expect(bulkNameMarker("")).toBeNull();
  });
});
