import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { entities } from "@/api/entityClient";
import { motion } from "framer-motion";
import {
  ShoppingBag,
  Plus,
  Loader2,
  Trash2,
  CalendarDays,
  Store,
  Coins,
  Package,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export default function Purchases() {
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [selectedCards, setSelectedCards] = useState([]);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [store, setStore] = useState("");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");

  // =========================
  // BUSCAR COMPRAS
  // =========================

  const {
  data: purchases = [],
  isLoading: loadingPurchases,
} = useQuery({
  queryKey: ["purchases"],
  queryFn: () =>
    entities.Purchase.list("-created_date", 500),
});

  // =========================
  // BUSCAR COLEÇÃO
  // =========================

  const {
  data: collection = [],
  isLoading: loadingCollection,
} = useQuery({
  queryKey: ["collection"],
  queryFn: () =>
    entities.CollectionCard.list("-created_date", 500),
});

  // =========================
  // TOTAL GASTO
  // =========================

  const totalSpent = useMemo(() => {
    return purchases.reduce((sum, purchase) => {
      return sum + Number(purchase.amount || 0);
    }, 0);
  }, [purchases]);

  // =========================
  // CRIAR COMPRA
  // =========================

  const createPurchase = useMutation({
    mutationFn: async () => {
      if (!amount || Number(amount) <= 0) {
        throw new Error("Informe o valor da compra.");
      }

      if (selectedCards.length === 0) {
        throw new Error("Selecione pelo menos uma carta.");
      }

      // Cada carta precisa indicar se a cópia já estava cadastrada
      // ou se a compra representa uma cópia adicional.
      const missingPurchaseMode = selectedCards.some(
        (card) =>
          card.purchaseMode !== "existing" &&
          card.purchaseMode !== "additional"
      );

      if (missingPurchaseMode) {
        throw new Error(
          "Escolha se cada carta já estava cadastrada ou se é uma cópia adicional."
        );
      }

      const invalidExistingQuantity = selectedCards.some((card) => {
        const quantity = Number(card.purchaseQuantity || 1);
        const currentQuantity = Number(card.quantity || 0);

        return (
          card.purchaseMode === "existing" &&
          quantity > currentQuantity
        );
      });

      if (invalidExistingQuantity) {
        throw new Error(
          "A quantidade comprada não pode ser maior que a quantidade já cadastrada na coleção."
        );
      }

      // Busca compras anteriores para preservar o estado original
      // mesmo quando houver várias compras da mesma entrada da coleção.
      const previousPurchases = await entities.Purchase.list(
        "-created_date",
        500
      );

      // Cartas que serão registradas dentro da compra.
      // Guardamos os valores anteriores para permitir o estorno posterior.
      const cardsPurchased = selectedCards.map((card) => {
        const earlierRecords = previousPurchases
          .filter((purchase) =>
            Array.isArray(purchase.cards_purchased) &&
            purchase.cards_purchased.some(
              (purchasedCard) =>
                String(purchasedCard.collection_card_id || "") ===
                String(card.id)
            )
          )
          .sort((a, b) =>
            new Date(a.created_date || a.date || 0).getTime() -
            new Date(b.created_date || b.date || 0).getTime()
          );

        const firstLinkedCard = earlierRecords
          .flatMap((purchase) => purchase.cards_purchased || [])
          .find(
            (purchasedCard) =>
              String(purchasedCard.collection_card_id || "") ===
              String(card.id)
          );

        return {
          collection_card_id: card.id,
          card_id: card.card_id,
          card_name: card.card_name,
          quantity: Number(card.purchaseQuantity || 1),
          purchase_mode: card.purchaseMode,
          image_url: card.image_url || "",
          previous_quantity: Number(card.quantity || 0),
          previous_status: card.status || "",
          previous_purchase_price: Number(card.purchase_price || 0),
          // A última compra vinculada não deve sobrescrever o estado
          // anterior à primeira compra ainda existente.
          restore_status:
            firstLinkedCard?.restore_status ??
            firstLinkedCard?.previous_status ??
            card.status ??
            "not_purchased",
          restore_purchase_price:
            firstLinkedCard?.restore_purchase_price ??
            firstLinkedCard?.previous_purchase_price ??
            Number(card.purchase_price || 0),
        };
      });

      // =========================
      // 1. CRIAR REGISTRO DA COMPRA
      // =========================

      const purchase = await entities.Purchase.create({
  amount: Number(amount),
  date,
  store: store.trim(),
  description: description.trim(),
  notes: notes.trim(),
  cards_purchased: cardsPurchased,
});

      const updatedCards = [];

      try {
        // =========================
        // 2. ATUALIZAR A COLEÇÃO
        // =========================

        for (const card of selectedCards) {
          const purchaseQuantity = Number(
            card.purchaseQuantity || 1
          );

          const currentQuantity = Number(card.quantity || 0);

          // Se a cópia já estava cadastrada, não soma novamente.
          // Se for uma cópia adicional, aumenta a quantidade.
          const nextQuantity =
            card.purchaseMode === "additional"
              ? currentQuantity + purchaseQuantity
              : currentQuantity;

          await entities.CollectionCard.update(
            card.id,
            {
              quantity: nextQuantity,
              status: "owned",
            }
          );

          updatedCards.push({
            id: card.id,
            quantity: currentQuantity,
            status: card.status,
            purchase_price: Number(card.purchase_price || 0),
          });
        }

        return purchase;
      } catch (error) {
        // Se uma atualização falhar no meio do processo,
        // tenta restaurar as cartas já atualizadas.
        for (const previousCard of updatedCards.reverse()) {
          try {
            await entities.CollectionCard.update(
              previousCard.id,
              {
                quantity: previousCard.quantity,
                status: previousCard.status,
                purchase_price: previousCard.purchase_price,
              }
            );
          } catch (rollbackError) {
            console.error(
              "Falha ao restaurar carta após erro na compra:",
              rollbackError
            );
          }
        }

        try {
          await entities.Purchase.delete(purchase.id);
        } catch (deleteError) {
          console.error(
            "Falha ao remover registro de compra incompleto:",
            deleteError
          );
        }

        throw new Error(
          "A compra foi criada, mas não foi possível atualizar a coleção. As alterações parciais foram revertidas quando possível."
        );
      }
    },

    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["purchases"],
      });

      queryClient.invalidateQueries({
        queryKey: ["collection"],
      });

      toast.success(
        "Compra registrada e coleção atualizada com sucesso!"
      );

      resetForm();
      setOpen(false);
    },

    onError: (error) => {
      toast.error(
        error.message ||
          "Não foi possível registrar a compra."
      );
    },
  });

  // =========================
  // EXCLUIR COMPRA
  // =========================

  const deletePurchase = useMutation({
    mutationFn: async (purchase) => {
      const purchaseList = await entities.Purchase.list(
        "-created_date",
        500
      );
      const collectionList = await entities.CollectionCard.list(
        "-created_date",
        500
      );

      const otherPurchases = purchaseList.filter(
        (item) => item.id !== purchase.id
      );
      const cardsPurchased = Array.isArray(purchase.cards_purchased)
        ? purchase.cards_purchased
        : [];

      const updatedCards = [];
      let legacyCards = 0;
      let missingCards = 0;
      let incompleteSnapshots = 0;

      try {
        for (const purchasedCard of cardsPurchased) {
          const collectionCardId = purchasedCard.collection_card_id;

          // Registros antigos não guardavam o ID da linha da coleção.
          // Não tentamos adivinhar qual cópia alterar usando apenas card_id.
          if (!collectionCardId) {
            legacyCards++;
            continue;
          }

          const collectionCard = collectionList.find(
            (card) => String(card.id) === String(collectionCardId)
          );

          if (!collectionCard) {
            missingCards++;
            continue;
          }

          const hasRestoreSnapshot =
            purchasedCard.restore_status !== undefined ||
            purchasedCard.previous_status !== undefined ||
            purchasedCard.restore_purchase_price !== undefined ||
            purchasedCard.previous_purchase_price !== undefined;

          if (!hasRestoreSnapshot) {
            incompleteSnapshots++;
          }

          const quantity = Math.max(
            1,
            Number(purchasedCard.quantity || 1)
          );
          const currentQuantity = Number(
            collectionCard.quantity || 0
          );
          const mode = purchasedCard.purchase_mode || "additional";

          // Estorna somente a quantidade adicionada por esta compra.
          // Compras marcadas como "existing" nunca aumentaram a quantidade.
          const nextQuantity =
            mode === "additional"
              ? Math.max(0, currentQuantity - quantity)
              : currentQuantity;

          const hasOtherLinkedPurchases = otherPurchases.some(
            (otherPurchase) =>
              Array.isArray(otherPurchase.cards_purchased) &&
              otherPurchase.cards_purchased.some(
                (otherCard) =>
                  String(otherCard.collection_card_id || "") ===
                  String(collectionCardId)
              )
          );

          // Se ainda existir outra compra vinculada à mesma linha,
          // mantemos o estado comprado. A última exclusão restaura
          // o estado anterior à primeira compra ainda registrada.
          const nextStatus = hasOtherLinkedPurchases
            ? collectionCard.status
            : purchasedCard.restore_status ??
              purchasedCard.previous_status ??
              collectionCard.status;

          const nextPurchasePrice = hasOtherLinkedPurchases
            ? collectionCard.purchase_price
            : purchasedCard.restore_purchase_price ??
              purchasedCard.previous_purchase_price ??
              collectionCard.purchase_price;

          updatedCards.push({
            id: collectionCard.id,
            quantity: currentQuantity,
            status: collectionCard.status,
            purchase_price: collectionCard.purchase_price,
          });

          await entities.CollectionCard.update(
            collectionCard.id,
            {
              quantity: nextQuantity,
              status: nextStatus,
              purchase_price: nextPurchasePrice,
            }
          );
        }

        // Só exclui o histórico depois que o estorno na coleção terminar.
        await entities.Purchase.delete(purchase.id);

        return {
          legacyCards,
          missingCards,
          incompleteSnapshots,
        };
      } catch (error) {
        // Se o estorno ou a exclusão falhar, tenta devolver a coleção
        // ao estado em que estava antes desta tentativa.
        for (const previousCard of updatedCards.reverse()) {
          try {
            await entities.CollectionCard.update(
              previousCard.id,
              {
                quantity: previousCard.quantity,
                status: previousCard.status,
                purchase_price: previousCard.purchase_price,
              }
            );
          } catch (rollbackError) {
            console.error(
              "Falha ao desfazer o estorno da compra:",
              rollbackError
            );
          }
        }

        throw error;
      }
    },

    onSuccess: (result) => {
      queryClient.invalidateQueries({
        queryKey: ["purchases"],
      });
      queryClient.invalidateQueries({
        queryKey: ["collection"],
      });

      if (
        result.legacyCards > 0 ||
        result.missingCards > 0 ||
        result.incompleteSnapshots > 0
      ) {
        toast.success(
          "Compra excluída. Alguns itens antigos não tinham dados completos para restaurar todos os campos da coleção."
        );
      } else {
        toast.success(
          "Compra excluída e coleção restaurada com sucesso!"
        );
      }
    },

    onError: (error) => {
      toast.error(
        error.message ||
          "Não foi possível excluir e estornar a compra."
      );
    },
  });

  // =========================
  // LIMPAR FORMULÁRIO
  // =========================

  function resetForm() {
    setSelectedCards([]);
    setAmount("");
    setDate(
      new Date().toISOString().slice(0, 10)
    );
    setStore("");
    setDescription("");
    setNotes("");
  }

  // =========================
  // SELECIONAR / DESSELECIONAR CARTA
  // =========================

  function toggleCard(card) {
    setSelectedCards((current) => {
      // Usa o ID do registro da coleção, não apenas o ID da carta.
      // Assim, cópias em registros separados podem ser selecionadas individualmente.
      const exists = current.some(
        (item) => item.id === card.id
      );

      if (exists) {
        return current.filter(
          (item) => item.id !== card.id
        );
      }

      return [
        ...current,
        {
          ...card,
          purchaseQuantity: 1,
          purchaseMode: "",
        },
      ];
    });
  }

  // =========================
  // MOEDA
  // =========================

  function formatCurrency(value) {
    return Number(value || 0).toLocaleString(
      "pt-BR",
      {
        style: "currency",
        currency: "BRL",
      }
    );
  }

  // =========================
  // DATA
  // =========================

  function formatDate(value) {
    if (!value) return "-";

    const dateValue = new Date(
      `${value}T00:00:00`
    );

    if (
      Number.isNaN(dateValue.getTime())
    ) {
      return value;
    }

    return dateValue.toLocaleDateString(
      "pt-BR"
    );
  }

  // =========================
  // TELA
  // =========================

  return (
    <div className="px-4 pt-6 pb-24 max-w-2xl mx-auto space-y-5">

      {/* =========================
          CABEÇALHO
      ========================= */}

      <motion.div
        initial={{
          opacity: 0,
          y: -10,
        }}
        animate={{
          opacity: 1,
          y: 0,
        }}
        className="flex items-center justify-between"
      >
        <div>
          <h1 className="font-display text-lg font-bold text-foreground">
            Compras
          </h1>

          <p className="text-xs text-muted-foreground">
            Histórico das suas compras
          </p>
        </div>

        <Button
          onClick={() => setOpen(true)}
          className="bg-primary hover:bg-primary/90 gap-2"
        >
          <Plus className="w-4 h-4" />
          Nova compra
        </Button>
      </motion.div>

      {/* =========================
          RESUMO
      ========================= */}

      <div className="grid grid-cols-2 gap-3">

        <div className="glass rounded-2xl p-4">
          <div className="flex items-center gap-2 text-muted-foreground mb-2">
            <ShoppingBag className="w-4 h-4" />

            <span className="text-xs">
              Compras
            </span>
          </div>

          <p className="text-xl font-display font-bold">
            {purchases.length}
          </p>
        </div>

        <div className="glass rounded-2xl p-4">
          <div className="flex items-center gap-2 text-muted-foreground mb-2">
            <Coins className="w-4 h-4" />

            <span className="text-xs">
              Total gasto
            </span>
          </div>

          <p className="text-xl font-display font-bold">
            {formatCurrency(totalSpent)}
          </p>
        </div>

      </div>

      {/* =========================
          LISTA DE COMPRAS
      ========================= */}

      {loadingPurchases ? (

        <div className="flex justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>

      ) : purchases.length === 0 ? (

        <div className="glass rounded-2xl p-8 text-center">

          <ShoppingBag className="w-10 h-10 mx-auto mb-3 text-muted-foreground" />

          <p className="font-display font-semibold">
            Nenhuma compra registrada
          </p>

          <p className="text-xs text-muted-foreground mt-2">
            As cartas da coleção não entram
            automaticamente aqui. Registre uma
            compra usando o botão acima.
          </p>

        </div>

      ) : (

        <div className="space-y-3">

          {purchases.map((purchase) => (

            <motion.div
              key={purchase.id}
              initial={{
                opacity: 0,
                y: 8,
              }}
              animate={{
                opacity: 1,
                y: 0,
              }}
              className="glass rounded-2xl p-4"
            >

              <div className="flex items-start justify-between gap-3">

                <div className="flex-1">

                  {/* VALOR */}

                  <div className="flex items-center gap-2">

                    <Coins className="w-4 h-4 text-gold" />

                    <span className="font-display font-semibold">
                      {formatCurrency(
                        purchase.amount
                      )}
                    </span>

                  </div>

                  {/* DATA / LOJA */}

                  <div className="flex flex-wrap gap-3 mt-2 text-xs text-muted-foreground">

                    <span className="flex items-center gap-1">
                      <CalendarDays className="w-3.5 h-3.5" />

                      {formatDate(
                        purchase.date
                      )}
                    </span>

                    {purchase.store && (
                      <span className="flex items-center gap-1">
                        <Store className="w-3.5 h-3.5" />

                        {purchase.store}
                      </span>
                    )}

                  </div>

                  {/* DESCRIÇÃO */}

                  {purchase.description && (
                    <p className="text-sm mt-3">
                      {purchase.description}
                    </p>
                  )}

                  {/* CARTAS DA COMPRA */}

                  {Array.isArray(
                    purchase.cards_purchased
                  ) &&
                    purchase.cards_purchased.length >
                      0 && (

                      <div className="mt-3 space-y-2">

                        {purchase.cards_purchased.map(
                          (card, index) => (

                            <div
                              key={`${card.card_id}-${index}`}
                              className="flex items-center gap-2"
                            >

                              {card.image_url && (
                                <img
                                  src={card.image_url}
                                  alt={card.card_name}
                                  className="w-8 h-11 rounded object-cover"
                                />
                              )}

                              <div className="text-xs">

                                <p className="font-medium">
                                  {card.card_name}
                                </p>

                                <p className="text-muted-foreground">
                                  {card.quantity || 1}{" "}
                                  cópia(s)
                                </p>

                              </div>

                            </div>

                          )
                        )}

                      </div>

                    )}

                </div>

                {/* EXCLUIR */}

                <Button
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => {

                    if (
                      window.confirm(
                        "Deseja excluir esta compra e estornar as alterações vinculadas na coleção?"
                      )
                    ) {
                      deletePurchase.mutate(
                        purchase
                      );
                    }

                  }}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>

              </div>

            </motion.div>

          ))}

        </div>

      )}

      {/* =========================
          MODAL NOVA COMPRA
      ========================= */}

      <Dialog
        open={open}
        onOpenChange={(value) => {

          setOpen(value);

          if (!value) {
            resetForm();
          }

        }}
      >

        <DialogContent className="bg-card border-border/50 max-w-lg max-h-[90vh] overflow-y-auto">

          <DialogHeader>

            <DialogTitle className="font-display">
              Registrar compra
            </DialogTitle>

          </DialogHeader>

          <div className="space-y-4">

            {/* =========================
                CARTAS
            ========================= */}

            <div>

              <Label className="text-xs text-muted-foreground">
                Cartas compradas
              </Label>

              {loadingCollection ? (

                <div className="flex justify-center py-6">
                  <Loader2 className="w-5 h-5 animate-spin text-primary" />
                </div>

              ) : collection.length === 0 ? (

                <div className="rounded-xl bg-secondary p-4 mt-2">

                  <p className="text-xs text-muted-foreground">
                    Sua coleção ainda está vazia.
                  </p>

                </div>

              ) : (

                <div className="mt-2 max-h-48 overflow-y-auto space-y-2">

                  {collection.map((card) => {

                    const selectedCard =
                      selectedCards.find(
                        (item) =>
                          item.id === card.id
                      );

                    const selected =
                      Boolean(selectedCard);

                    return (

                      <div
                        key={card.id}
                        className={`w-full p-2 rounded-xl text-left border transition ${
                          selected
                            ? "border-primary bg-primary/10"
                            : "border-border/30 bg-secondary/50"
                        }`}
                      >
                        <div className="flex items-center gap-3">

                        {/* CHECKBOX */}

                        <Checkbox
                          checked={selected}
                          onCheckedChange={() =>
                            toggleCard(card)
                          }
                        />

                        {/* IMAGEM */}

                        {card.image_url && (
                          <img
                            src={card.image_url}
                            alt={card.card_name}
                            className="w-9 h-12 rounded object-cover"
                          />
                        )}

                        {/* NOME / QUANTIDADE */}

                        <div
                          className="min-w-0 flex-1 cursor-pointer"
                          onClick={() =>
                            toggleCard(card)
                          }
                        >

                          <p className="text-xs font-medium truncate">
                            {card.card_name}
                          </p>

                          <p className="text-[10px] text-muted-foreground">
                            Na coleção:{" "}
                            {card.quantity || 0}{" "}
                            cópia(s)
                          </p>

                        </div>

                      </div>

                      {/* OPÇÃO C: TIPO DE CÓPIA E QUANTIDADE */}

                      {selected && (
                        <div className="mt-2 grid grid-cols-1 gap-2">
                          <div>
                            <Label className="text-[10px] text-muted-foreground">
                              Como registrar esta compra?
                            </Label>

                            <select
                              value={selectedCard.purchaseMode || ""}
                              onChange={(e) => {
                                const value = e.target.value;

                                setSelectedCards((current) =>
                                  current.map((item) =>
                                    item.id === card.id
                                      ? {
                                          ...item,
                                          purchaseMode: value,
                                          purchaseQuantity:
                                            value === "existing"
                                              ? Math.min(
                                                  Number(item.purchaseQuantity || 1),
                                                  Math.max(1, Number(card.quantity || 1))
                                                )
                                              : item.purchaseQuantity,
                                        }
                                      : item
                                  )
                                );
                              }}
                              className="w-full h-9 mt-1 rounded-md bg-secondary border border-border/50 px-2 text-xs text-foreground"
                            >
                              <option value="">
                                Selecione uma opção...
                              </option>
                              <option value="existing">
                                Cópia já cadastrada (não soma)
                              </option>
                              <option value="additional">
                                Nova cópia adicional (soma)
                              </option>
                            </select>
                          </div>

                          <div className="w-28">
                            <Label className="text-[10px] text-muted-foreground">
                              Quantidade comprada
                            </Label>

                            <Input
                              type="number"
                              min="1"
                              max={
                                selectedCard.purchaseMode === "existing"
                                  ? Math.max(1, Number(card.quantity || 1))
                                  : undefined
                              }
                              value={selectedCard.purchaseQuantity}
                              onChange={(e) => {
                                const value = Math.max(
                                  1,
                                  parseInt(e.target.value, 10) || 1
                                );

                                setSelectedCards((current) =>
                                  current.map((item) =>
                                    item.id === card.id
                                      ? {
                                          ...item,
                                          purchaseQuantity: value,
                                        }
                                      : item
                                  )
                                );
                              }}
                              className="bg-secondary border-border/50 h-8 mt-1 text-xs"
                            />
                          </div>

                          <p className="text-[10px] text-muted-foreground">
                            {selectedCard.purchaseMode === "existing"
                              ? "A quantidade na coleção será mantida; apenas o status passará para Comprada."
                              : selectedCard.purchaseMode === "additional"
                                ? "A quantidade informada será somada à quantidade atual da coleção."
                                : "Escolha uma opção para definir como a quantidade da coleção será atualizada."}
                          </p>
                        </div>
                      )}
                      </div>

                    );

                  })}

                </div>

              )}

            </div>

            {/* =========================
                VALOR
            ========================= */}

            <div>

              <Label className="text-xs text-muted-foreground">
                Valor pago
              </Label>

              <Input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) =>
                  setAmount(e.target.value)
                }
                placeholder="0,00"
                className="bg-secondary border-border/50 mt-1"
              />

            </div>

            {/* =========================
                DATA
            ========================= */}

            <div>

              <Label className="text-xs text-muted-foreground">
                Data da compra
              </Label>

              <Input
                type="date"
                value={date}
                onChange={(e) =>
                  setDate(e.target.value)
                }
                className="bg-secondary border-border/50 mt-1"
              />

            </div>

            {/* =========================
                LOJA
            ========================= */}

            <div>

              <Label className="text-xs text-muted-foreground">
                Loja
              </Label>

              <Input
                value={store}
                onChange={(e) =>
                  setStore(e.target.value)
                }
                placeholder="Ex.: Mercado Livre, loja física..."
                className="bg-secondary border-border/50 mt-1"
              />

            </div>

            {/* =========================
                DESCRIÇÃO
            ========================= */}

            <div>

              <Label className="text-xs text-muted-foreground">
                Descrição
              </Label>

              <Input
                value={description}
                onChange={(e) =>
                  setDescription(e.target.value)
                }
                placeholder="Ex.: Compra de cartas para deck"
                className="bg-secondary border-border/50 mt-1"
              />

            </div>

            {/* =========================
                OBSERVAÇÕES
            ========================= */}

            <div>

              <Label className="text-xs text-muted-foreground">
                Observações
              </Label>

              <Textarea
                value={notes}
                onChange={(e) =>
                  setNotes(e.target.value)
                }
                placeholder="Observações sobre a compra..."
                className="bg-secondary border-border/50 mt-1"
              />

            </div>

            {/* =========================
                SALVAR
            ========================= */}

            <Button
              onClick={() =>
                createPurchase.mutate()
              }
              disabled={
                createPurchase.isPending
              }
              className="w-full bg-primary hover:bg-primary/90"
            >

              {createPurchase.isPending ? (

                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Salvando...
                </>

              ) : (

                <>
                  <Package className="w-4 h-4 mr-2" />
                  Registrar compra
                </>

              )}

            </Button>

          </div>

        </DialogContent>

      </Dialog>

    </div>
  );
}