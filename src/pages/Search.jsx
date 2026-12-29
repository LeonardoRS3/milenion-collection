import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search as SearchIcon,
  Loader2,
  Star,
  Plus,
  SlidersHorizontal,
  X,
  RefreshCw,
  BookOpen,
  CalendarDays,
  ChevronDown,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { motion } from "framer-motion";
import AddCardSheet from "@/components/collection/AddCardSheet";
import { entities } from "@/api/entityClient";
import { createPurchaseFromCard } from "@/lib/purchaseService";
import { fetchCardCatalog } from "@/lib/cardCatalogService";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const PAGE_SIZE = 30;

const CATEGORY_OPTIONS = [
  ["all", "Todos os tipos"],
  ["monster", "Monstros"],
  ["spell", "Magias"],
  ["trap", "Armadilhas"],
  ["fusion", "Fusão"],
  ["synchro", "Sincro"],
  ["xyz", "XYZ"],
  ["link", "Link"],
  ["ritual", "Ritual"],
  ["pendulum", "Pêndulo"],
];

const SORT_OPTIONS = [
  ["name-asc", "Nome: A–Z"],
  ["name-desc", "Nome: Z–A"],
  ["atk-desc", "Maior ATK primeiro"],
  ["atk-asc", "Menor ATK primeiro"],
  ["def-desc", "Maior DEF primeiro"],
  ["def-asc", "Menor DEF primeiro"],
  ["level-desc", "Maior nível/Rank primeiro"],
  ["level-asc", "Menor nível/Rank primeiro"],
  ["date-desc", "Mais recentes primeiro"],
  ["date-asc", "Mais antigas primeiro"],
];

const ATTRIBUTE_OPTIONS = ["DARK", "LIGHT", "EARTH", "WATER", "FIRE", "WIND", "DIVINE"];

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

function getMiscInfo(card) {
  if (Array.isArray(card?.misc_info)) return card.misc_info[0] || {};
  return card?.misc_info || {};
}

function getReleaseDate(card) {
  const misc = getMiscInfo(card);
  const date = misc.tcg_date || misc.ocg_date || "";
  const timestamp = date ? Date.parse(`${date}T00:00:00Z`) : NaN;
  return Number.isFinite(timestamp) ? timestamp : null;
}

function getNewestSortValue(card) {
  const index = Number(card?.__catalogNewestIndex);
  if (Number.isFinite(index)) return index;

  const date = getReleaseDate(card);
  return date == null ? null : -date;
}

function isLinkMonster(card) {
  const type = normalizeText(card?.type);
  const frameType = normalizeText(card?.frameType);
  return type.includes("link monster") || frameType === "link";
}

function getLevelOrRank(card) {
  // A API pode incluir level=0 em alguns registros Link.
  // Para Link Monster, linkval é a fonte correta; para os demais, usa level/rank.
  const value = isLinkMonster(card) ? card?.linkval : card?.level;

  if (value === null || value === undefined || value === "") {
    return null;
  }

  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

function getLevelLabel(card) {
  if (isLinkMonster(card)) return "Link";
  const type = normalizeText(card?.type);
  if (type.includes("xyz")) return "Rank";
  return "Nível";
}

function getBanlistStatus(card, format) {
  const info = Array.isArray(card?.banlist_info)
    ? card.banlist_info[0]
    : card?.banlist_info;
  if (!info) return "";
  if (format === "tcg") return info.ban_tcg || "";
  if (format === "ocg") return info.ban_ocg || "";
  return info.ban_goat || "";
}

function matchesCategory(card, category) {
  const type = normalizeText(card.type);
  if (category === "all") return true;
  if (category === "monster") return type.includes("monster");
  if (category === "spell") return type.includes("spell card");
  if (category === "trap") return type.includes("trap card");
  if (category === "fusion") return type.includes("fusion monster");
  if (category === "synchro") return type.includes("synchro monster");
  if (category === "xyz") return type.includes("xyz monster");
  if (category === "link") return type.includes("link monster");
  // Inclui Ritual Monster e Ritual Effect Monster (incluindo versões Pêndulo).
  if (category === "ritual") return type.includes("ritual") && type.includes("monster");
  if (category === "pendulum") return type.includes("pendulum");
  return true;
}

function compareNumbers(a, b, direction) {
  const parsedLeft = a == null ? NaN : Number(a);
  const parsedRight = b == null ? NaN : Number(b);
  const left = Number.isFinite(parsedLeft) ? parsedLeft : null;
  const right = Number.isFinite(parsedRight) ? parsedRight : null;
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return direction * (left - right);
}

function sortCards(cards, sortBy) {
  const sorted = [...cards];

  sorted.sort((a, b) => {
    let result = 0;

    switch (sortBy) {
      case "name-desc":
        result = b.name.localeCompare(a.name, "pt-BR", { sensitivity: "base" });
        break;
      case "atk-desc":
        result = compareNumbers(a.atk, b.atk, -1);
        break;
      case "atk-asc":
        result = compareNumbers(a.atk, b.atk, 1);
        break;
      case "def-desc":
        result = compareNumbers(a.def, b.def, -1);
        break;
      case "def-asc":
        result = compareNumbers(a.def, b.def, 1);
        break;
      case "level-desc":
        result = compareNumbers(getLevelOrRank(a), getLevelOrRank(b), -1);
        break;
      case "level-asc":
        result = compareNumbers(getLevelOrRank(a), getLevelOrRank(b), 1);
        break;
      case "date-desc":
        // A API ordena sort=new do mais recente para o mais antigo.
        result = compareNumbers(getNewestSortValue(a), getNewestSortValue(b), 1);
        break;
      case "date-asc":
        result = compareNumbers(getNewestSortValue(a), getNewestSortValue(b), -1);
        break;
      case "name-asc":
      default:
        result = a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
        break;
    }

    if (result === 0) {
      return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
    }
    return result;
  });

  return sorted;
}

function SelectField({ label, value, onChange, children, disabled = false }) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="h-10 w-full rounded-lg border border-border/50 bg-secondary px-2.5 text-xs text-foreground outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
      >
        {children}
      </select>
    </label>
  );
}

function CatalogCard({ card, onOpen, onAddCollection, onAddWishlist }) {
  const image = card.card_images?.[0]?.image_url_small || card.card_images?.[0]?.image_url || "";
  const stats = card.atk != null || card.def != null;
  const level = getLevelOrRank(card);

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="glass min-w-0 overflow-hidden rounded-xl border border-border/30"
    >
      <button type="button" onClick={onOpen} className="block w-full p-2 text-left">
        <div className="aspect-[3/4] overflow-hidden rounded-lg bg-secondary">
          {image ? (
            <img
              src={image}
              alt={card.name}
              loading="lazy"
              className="h-full w-full object-cover"
              onError={(event) => { event.currentTarget.style.opacity = "0"; }}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">Sem imagem</div>
          )}
        </div>
        <h3 className="mt-2 line-clamp-2 min-h-9 text-xs font-semibold text-foreground">{card.name}</h3>
        <p className="mt-1 line-clamp-1 text-[10px] text-muted-foreground">{card.type}</p>
        {stats && (
          <p className="mt-1 text-[10px] text-muted-foreground">
            ATK {card.atk ?? "—"} / DEF {card.def ?? "—"}
          </p>
        )}
        {level != null && (
          <p className="mt-1 text-[10px] text-muted-foreground">{getLevelLabel(card)} {level}</p>
        )}
      </button>
      <div className="flex gap-1 border-t border-border/30 p-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 min-w-0 flex-1 gap-1 px-1 text-[10px] hover:bg-primary/10"
          onClick={onAddCollection}
        >
          <Plus className="h-3.5 w-3.5 text-primary" />
          Coleção
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 min-w-0 flex-1 gap-1 px-1 text-[10px] hover:bg-gold/10"
          onClick={onAddWishlist}
        >
          <Star className="h-3.5 w-3.5 text-gold" />
          Wishlist
        </Button>
      </div>
    </motion.article>
  );
}

export default function Search() {
  const [searchTerm, setSearchTerm] = useState("");
  const [category, setCategory] = useState("all");
  const [attribute, setAttribute] = useState("all");
  const [race, setRace] = useState("all");
  const [archetype, setArchetype] = useState("");
  const [format, setFormat] = useState("all");
  const [banlistFormat, setBanlistFormat] = useState("tcg");
  const [banlistStatus, setBanlistStatus] = useState("all");
  const [minLevel, setMinLevel] = useState("");
  const [maxLevel, setMaxLevel] = useState("");
  const [minAtk, setMinAtk] = useState("");
  const [maxAtk, setMaxAtk] = useState("");
  const [minDef, setMinDef] = useState("");
  const [maxDef, setMaxDef] = useState("");
  const [sortBy, setSortBy] = useState("name-asc");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [addingCard, setAddingCard] = useState(null);
  const [selectedCard, setSelectedCard] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const queryClient = useQueryClient();

  const catalogQuery = useQuery({
    queryKey: ["ygoprodeck-card-catalog-v7"],
    queryFn: () => fetchCardCatalog(),
    staleTime: 48 * 60 * 60 * 1000,
    gcTime: 7 * 24 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    retry: 1,
  });

  const cards = catalogQuery.data || [];
  const hasReleaseOrder = cards.some((card) =>
    Number.isFinite(Number(card.__catalogNewestIndex)) || getReleaseDate(card) != null
  );

  const races = useMemo(() => {
    return [...new Set(cards.map((card) => card.race).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }));
  }, [cards]);

  const formats = useMemo(() => {
    const values = cards.flatMap((card) => {
      const misc = getMiscInfo(card);
      return Array.isArray(misc.formats) ? misc.formats : [];
    });
    return [...new Set(values)].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [cards]);

  const filteredCards = useMemo(() => {
    const term = normalizeText(searchTerm.trim());
    const archetypeTerm = normalizeText(archetype.trim());

    const filtered = cards.filter((card) => {
      if (!matchesCategory(card, category)) return false;
      if (attribute !== "all" && card.attribute !== attribute) return false;
      if (race !== "all" && card.race !== race) return false;

      if (archetypeTerm && !normalizeText(card.archetype).includes(archetypeTerm)) {
        return false;
      }

      if (term) {
        const searchable = normalizeText([
          card.name,
          card.id,
          card.type,
          card.race,
          card.attribute,
          card.archetype,
          card.desc,
        ].join(" "));
        if (!searchable.includes(term)) return false;
      }

      if (format !== "all") {
        const cardFormats = getMiscInfo(card).formats || [];
        if (!cardFormats.some((item) => normalizeText(item) === normalizeText(format))) {
          return false;
        }
      }

      if (banlistStatus !== "all") {
        const status = getBanlistStatus(card, banlistFormat);
        if (normalizeText(status) !== normalizeText(banlistStatus)) return false;
      }

      const level = getLevelOrRank(card);
      if (minLevel !== "" && (level == null || level < Number(minLevel))) return false;
      if (maxLevel !== "" && (level == null || level > Number(maxLevel))) return false;

      if (minAtk !== "" && (card.atk == null || Number(card.atk) < Number(minAtk))) return false;
      if (maxAtk !== "" && (card.atk == null || Number(card.atk) > Number(maxAtk))) return false;
      if (minDef !== "" && (card.def == null || Number(card.def) < Number(minDef))) return false;
      if (maxDef !== "" && (card.def == null || Number(card.def) > Number(maxDef))) return false;

      return true;
    });

    return sortCards(filtered, sortBy);
  }, [
    cards,
    searchTerm,
    category,
    attribute,
    race,
    archetype,
    format,
    banlistFormat,
    banlistStatus,
    minLevel,
    maxLevel,
    minAtk,
    maxAtk,
    minDef,
    maxDef,
    sortBy,
  ]);

  const setFilterValue = (setter) => (value) => {
    setter(value);
    setVisibleCount(PAGE_SIZE);
  };

  const resetFilters = () => {
    setSearchTerm("");
    setCategory("all");
    setAttribute("all");
    setRace("all");
    setArchetype("");
    setFormat("all");
    setBanlistFormat("tcg");
    setBanlistStatus("all");
    setMinLevel("");
    setMaxLevel("");
    setMinAtk("");
    setMaxAtk("");
    setMinDef("");
    setMaxDef("");
    setSortBy("name-asc");
    setVisibleCount(PAGE_SIZE);
  };

  const addToCollection = useMutation({
    mutationFn: async ({ card, formData }) => {
      const imageUrl = card.card_images?.[0]?.image_url_small || "";
      let createdCollectionCard;

      createdCollectionCard = await entities.CollectionCard.create({
        card_name: card.name,
        card_id: String(card.id),
        image_url: imageUrl,
        card_type: card.type,
        attribute: card.attribute || "",
        archetype: card.archetype || "",
        rarity: formData.rarity || card.card_sets?.[0]?.set_rarity || "",
        quantity: Number(formData.quantity) || 1,
        purchase_price: Number(formData.purchase_price) || 0,
        current_price: card.card_prices?.[0]?.tcgplayer_price
          ? parseFloat(card.card_prices[0].tcgplayer_price)
          : 0,
        status: formData.status,
        priority: formData.priority,
        condition: formData.condition,
        language: formData.language,
        notes: formData.notes,
        level: card.level || 0,
        atk: card.atk || 0,
        def: card.def || 0,
      });

      if (formData.status === "owned") {
        try {
          await createPurchaseFromCard({
            cardId: card.id,
            cardName: card.name,
            imageUrl,
            quantity: formData.quantity,
            purchasePrice: formData.purchase_price,
            notes: formData.notes,
          });
        } catch (error) {
          try {
            await entities.CollectionCard.delete(createdCollectionCard.id);
          } catch (rollbackError) {
            console.error("Falha ao reverter inclusão na coleção:", rollbackError);
          }
          throw new Error("A carta não foi adicionada porque o registro da compra falhou.");
        }
      }

      return createdCollectionCard;
    },
    onSuccess: (_created, { formData }) => {
      queryClient.invalidateQueries({ queryKey: ["collection"] });
      queryClient.invalidateQueries({ queryKey: ["purchases"] });
      toast.success(
        formData.status === "owned"
          ? "Carta adicionada e compra registrada!"
          : "Carta adicionada à coleção!"
      );
      setAddingCard(null);
    },
    onError: (error) => toast.error(error.message || "Não foi possível adicionar a carta."),
  });

  const addToWishlist = useMutation({
    mutationFn: (card) => entities.WishlistCard.create({
      card_name: card.name,
      card_id: String(card.id),
      image_url: card.card_images?.[0]?.image_url_small || "",
      card_type: card.type,
      rarity: card.card_sets?.[0]?.set_rarity || "",
      current_price: card.card_prices?.[0]?.tcgplayer_price
        ? parseFloat(card.card_prices[0].tcgplayer_price)
        : 0,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["wishlist"] });
      toast.success("Carta adicionada à Wishlist!");
    },
    onError: (error) => toast.error(error.message || "Não foi possível adicionar à Wishlist."),
  });

  const releaseDate = selectedCard ? getReleaseDate(selectedCard) : null;
  const miscInfo = selectedCard ? getMiscInfo(selectedCard) : {};
  const selectedBanlist = selectedCard ? (selectedCard.banlist_info?.[0] || selectedCard.banlist_info || {}) : {};

  return (
    <>
      <div className="mx-auto max-w-6xl space-y-5 px-4 pb-28 pt-6">
        <header className="space-y-1">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-primary" />
            <h1 className="font-display text-lg font-bold">Banco de Cartas</h1>
          </div>
          <p className="text-xs text-muted-foreground">
            Explore o catálogo de Yu-Gi-Oh!, filtre e encontre cartas para sua coleção ou Wishlist.
          </p>
        </header>

        <div className="glass space-y-3 rounded-2xl p-3">
          <div className="relative">
            <SearchIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchTerm}
              onChange={(event) => setFilterValue(setSearchTerm)(event.target.value)}
              placeholder="Buscar nome, código, efeito ou arquétipo..."
              className="h-11 bg-secondary pl-10 pr-10"
              disabled={catalogQuery.isLoading && !cards.length}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setFilterValue(setSearchTerm)("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-label="Limpar busca"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <SelectField label="Tipo de carta" value={category} onChange={setFilterValue(setCategory)}>
              {CATEGORY_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </SelectField>
            <SelectField label="Ordenar por" value={sortBy} onChange={setFilterValue(setSortBy)}>
              {SORT_OPTIONS.map(([value, label]) => (
                <option
                  key={value}
                  value={value}
                  disabled={!hasReleaseOrder && (value === "date-desc" || value === "date-asc")}
                >
                  {label}
                </option>
              ))}
            </SelectField>
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen((current) => !current)}
            className="flex w-full items-center justify-between rounded-lg border border-border/40 bg-secondary/60 px-3 py-2.5 text-xs font-medium text-foreground"
          >
            <span className="flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-primary" /> Filtros avançados</span>
            <ChevronDown className={`h-4 w-4 transition-transform ${filtersOpen ? "rotate-180" : ""}`} />
          </button>

          {filtersOpen && (
            <div className="space-y-3 border-t border-border/30 pt-3">
              <div className="grid grid-cols-2 gap-2">
                <SelectField label="Atributo" value={attribute} onChange={setFilterValue(setAttribute)}>
                  <option value="all">Todos</option>
                  {ATTRIBUTE_OPTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
                </SelectField>
                <SelectField label="Raça / Tipo" value={race} onChange={setFilterValue(setRace)}>
                  <option value="all">Todas</option>
                  {races.map((item) => <option key={item} value={item}>{item}</option>)}
                </SelectField>
              </div>

              <label className="block space-y-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">Arquétipo</span>
                <Input
                  value={archetype}
                  onChange={(event) => setFilterValue(setArchetype)(event.target.value)}
                  placeholder="Ex.: Blue-Eyes, Dark Magician..."
                  className="h-10 bg-secondary text-xs"
                />
              </label>

              <SelectField label="Formato" value={format} onChange={setFilterValue(setFormat)} disabled={formats.length === 0}>
                <option value="all">Todos os formatos</option>
                {formats.map((item) => <option key={item} value={item}>{item}</option>)}
              </SelectField>

              <div className="grid grid-cols-2 gap-2">
                <SelectField label="Banlist" value={banlistFormat} onChange={(value) => { setBanlistFormat(value); setBanlistStatus("all"); setVisibleCount(PAGE_SIZE); }}>
                  <option value="tcg">TCG</option>
                  <option value="ocg">OCG</option>
                  <option value="goat">GOAT</option>
                </SelectField>
                <SelectField label="Status na banlist" value={banlistStatus} onChange={setFilterValue(setBanlistStatus)}>
                  <option value="all">Todos</option>
                  <option value="Forbidden">Forbidden</option>
                  <option value="Limited">Limited</option>
                  <option value="Semi-Limited">Semi-Limited</option>
                </SelectField>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">Nível / Rank / Link</span>
                <div className="grid grid-cols-2 gap-2">
                  <Input type="number" min="0" value={minLevel} onChange={(event) => setFilterValue(setMinLevel)(event.target.value)} placeholder="Mínimo" className="h-10 bg-secondary text-xs" />
                  <Input type="number" min="0" value={maxLevel} onChange={(event) => setFilterValue(setMaxLevel)(event.target.value)} placeholder="Máximo" className="h-10 bg-secondary text-xs" />
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">ATK mínimo e máximo</span>
                <div className="grid grid-cols-2 gap-2">
                  <Input type="number" min="0" value={minAtk} onChange={(event) => setFilterValue(setMinAtk)(event.target.value)} placeholder="ATK mínimo" className="h-10 bg-secondary text-xs" />
                  <Input type="number" min="0" value={maxAtk} onChange={(event) => setFilterValue(setMaxAtk)(event.target.value)} placeholder="ATK máximo" className="h-10 bg-secondary text-xs" />
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">DEF mínimo e máximo</span>
                <div className="grid grid-cols-2 gap-2">
                  <Input type="number" min="0" value={minDef} onChange={(event) => setFilterValue(setMinDef)(event.target.value)} placeholder="DEF mínimo" className="h-10 bg-secondary text-xs" />
                  <Input type="number" min="0" value={maxDef} onChange={(event) => setFilterValue(setMaxDef)(event.target.value)} placeholder="DEF máximo" className="h-10 bg-secondary text-xs" />
                </div>
              </div>

              <Button type="button" variant="outline" className="w-full gap-2" onClick={resetFilters}>
                <X className="h-4 w-4" /> Limpar todos os filtros
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-foreground">
              {catalogQuery.isLoading && !cards.length ? "Carregando catálogo..." : `${filteredCards.length.toLocaleString("pt-BR")} cartas encontradas`}
            </p>
            {cards.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                Catálogo completo: {cards.length.toLocaleString("pt-BR")} cartas • cache local por até 48 horas
              </p>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={() => {
              queryClient.fetchQuery({
                queryKey: ["ygoprodeck-card-catalog-v7"],
                queryFn: () => fetchCardCatalog({ forceRefresh: true }),
                staleTime: 0,
              }).then(() => toast.success("Catálogo atualizado.")).catch((error) => {
                toast.error(error?.message || "Não foi possível atualizar o catálogo.");
              });
            }}
            disabled={catalogQuery.isFetching}
          >
            {catalogQuery.isFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Atualizar catálogo
          </Button>
        </div>

        {catalogQuery.isLoading && !cards.length && (
          <div className="glass flex flex-col items-center gap-3 rounded-xl px-5 py-12 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <div className="space-y-1">
              <p className="text-sm font-medium">Carregando todas as cartas</p>
              <p className="text-xs text-muted-foreground">Na primeira visita, o catálogo completo é baixado e salvo no navegador para evitar novas consultas desnecessárias.</p>
            </div>
          </div>
        )}

        {catalogQuery.isError && !cards.length && (
          <div className="glass rounded-xl p-5 text-center">
            <Info className="mx-auto mb-2 h-7 w-7 text-destructive" />
            <p className="text-sm font-semibold">Não foi possível carregar o catálogo.</p>
            <p className="mt-1 text-xs text-muted-foreground">Verifique a conexão e tente novamente. Nenhum dado da sua coleção foi alterado.</p>
            <Button type="button" onClick={() => catalogQuery.refetch()} className="mt-4 gap-2">
              <RefreshCw className="h-4 w-4" /> Tentar novamente
            </Button>
          </div>
        )}

        {!catalogQuery.isLoading && cards.length > 0 && filteredCards.length === 0 && (
          <div className="glass rounded-xl px-5 py-12 text-center">
            <SearchIcon className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-medium">Nenhuma carta encontrada.</p>
            <p className="mt-1 text-xs text-muted-foreground">Experimente mudar os termos da busca ou limpar os filtros.</p>
            <Button type="button" variant="outline" className="mt-4" onClick={resetFilters}>Limpar filtros</Button>
          </div>
        )}

        {filteredCards.length > 0 && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {filteredCards.slice(0, visibleCount).map((card) => (
                <CatalogCard
                  key={card.id}
                  card={card}
                  onOpen={() => setSelectedCard(card)}
                  onAddCollection={() => setAddingCard(card)}
                  onAddWishlist={() => addToWishlist.mutate(card)}
                />
              ))}
            </div>
            {visibleCount < filteredCards.length && (
              <div className="flex flex-col items-center gap-2 py-3">
                <p className="text-xs text-muted-foreground">
                  Mostrando {Math.min(visibleCount, filteredCards.length).toLocaleString("pt-BR")} de {filteredCards.length.toLocaleString("pt-BR")} cartas
                </p>
                <Button type="button" variant="outline" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
                  Mostrar mais {Math.min(PAGE_SIZE, filteredCards.length - visibleCount)} cartas
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      <Dialog open={!!selectedCard} onOpenChange={(open) => !open && setSelectedCard(null)}>
        {selectedCard && (
          <DialogContent className="flex max-h-[88dvh] w-[calc(100vw-1.5rem)] max-w-xl flex-col gap-0 overflow-hidden border-border/50 bg-card p-0 shadow-xl">
            <DialogHeader className="shrink-0 border-b border-border/40 px-4 py-4 pr-12 text-left">
              <DialogTitle className="font-display text-base leading-snug">{selectedCard.name}</DialogTitle>
              <DialogDescription>{selectedCard.type}</DialogDescription>
            </DialogHeader>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
              <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-3 sm:grid-cols-[128px_minmax(0,1fr)] sm:gap-4">
                <img
                  src={selectedCard.card_images?.[0]?.image_url || selectedCard.card_images?.[0]?.image_url_small || ""}
                  alt={selectedCard.name}
                  className="w-full self-start rounded-lg object-contain"
                />
                <div className="min-w-0 space-y-2 break-words text-xs">
                  <p><strong>Código:</strong> {selectedCard.id}</p>
                  {selectedCard.attribute && <p><strong>Atributo:</strong> {selectedCard.attribute}</p>}
                  {selectedCard.race && <p><strong>Raça:</strong> {selectedCard.race}</p>}
                  {selectedCard.archetype && <p><strong>Arquétipo:</strong> {selectedCard.archetype}</p>}
                  {getLevelOrRank(selectedCard) != null && <p><strong>{getLevelLabel(selectedCard)}:</strong> {getLevelOrRank(selectedCard)}</p>}
                  {selectedCard.atk != null && <p><strong>ATK:</strong> {selectedCard.atk}</p>}
                  {selectedCard.def != null && <p><strong>DEF:</strong> {selectedCard.def}</p>}
                  {releaseDate && <p className="flex flex-wrap items-center gap-1"><CalendarDays className="h-3.5 w-3.5 shrink-0" /><strong>Lançamento:</strong> {new Date(releaseDate).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</p>}
                  {selectedBanlist.ban_tcg && <p><strong>Banlist TCG:</strong> {selectedBanlist.ban_tcg}</p>}
                  {selectedBanlist.ban_ocg && <p><strong>Banlist OCG:</strong> {selectedBanlist.ban_ocg}</p>}
                  {miscInfo.formats?.length > 0 && <p><strong>Formatos:</strong> {miscInfo.formats.join(", ")}</p>}
                </div>
              </div>

              <div className="space-y-1">
                <h3 className="text-xs font-semibold">Descrição / Efeito</h3>
                <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{selectedCard.desc}</p>
              </div>

              {selectedCard.card_sets?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold">Coleções e raridades ({selectedCard.card_sets.length})</h3>
                  <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg bg-secondary/50 p-2">
                    {selectedCard.card_sets.slice(0, 30).map((set) => (
                      <div key={`${set.set_code}-${set.set_name}-${set.set_rarity}`} className="flex flex-wrap justify-between gap-1 text-[10px]">
                        <span className="text-foreground">{set.set_name} ({set.set_code})</span>
                        <span className="text-muted-foreground">{set.set_rarity}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="grid shrink-0 grid-cols-1 gap-2 border-t border-border/40 bg-card px-4 py-3 sm:grid-cols-2">
              <Button type="button" onClick={() => { setAddingCard(selectedCard); setSelectedCard(null); }} className="w-full gap-2">
                <Plus className="h-4 w-4" /> Adicionar à Coleção
              </Button>
              <Button type="button" variant="outline" onClick={() => addToWishlist.mutate(selectedCard)} disabled={addToWishlist.isPending} className="w-full gap-2">
                <Star className="h-4 w-4" /> Adicionar à Wishlist
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>

      <AddCardSheet
        open={!!addingCard}
        onClose={() => setAddingCard(null)}
        card={addingCard}
        isLoading={addToCollection.isPending}
        onConfirm={(formData) => addToCollection.mutate({ card: addingCard, formData })}
      />
    </>
  );
}
