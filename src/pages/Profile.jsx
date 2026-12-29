import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { entities } from "@/api/entityClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  LogOut,
  Layers,
  DollarSign,
  Star,
  BookOpen,
  History,
  ChevronRight,
  Pencil,
  Check,
  X,
  Loader2,
  Camera,
  Trash2,
  CalendarDays,
  Settings2,
} from "lucide-react";
import { motion } from "framer-motion";
import { useToast } from "@/components/ui/use-toast";
import StatCard from "@/components/ui/StatCard";
import {
  useAuth,
  getUserDisplayName,
  getUserAvatarUrl,
  getUserAvatarInitial,
} from "@/lib/AuthContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { supabase } from "@/api/supabaseClient";

export default function Profile() {
  const { user, logout, updateProfile } = useAuth();
  const { toast } = useToast();

  const [isEditingNickname, setIsEditingNickname] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState(user?.nickname || "");
  const [isSavingNickname, setIsSavingNickname] = useState(false);

  const [isEditingBio, setIsEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState(user?.bio || "");
  const [isSavingBio, setIsSavingBio] = useState(false);

  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isRemovingAvatar, setIsRemovingAvatar] = useState(false);
  const [isSavingPreferences, setIsSavingPreferences] = useState(false);
  const avatarInputRef = useRef(null);

  const [showStats, setShowStats] = useState(
    user?.profile_preferences?.show_stats !== false
  );
  const [useGoogleAvatar, setUseGoogleAvatar] = useState(
    user?.profile_preferences?.use_google_avatar !== false
  );

  useEffect(() => {
    setNicknameDraft(user?.nickname || "");
    setBioDraft(user?.bio || "");
    setShowStats(user?.profile_preferences?.show_stats !== false);
    setUseGoogleAvatar(user?.profile_preferences?.use_google_avatar !== false);
  }, [
    user?.id,
    user?.nickname,
    user?.bio,
    user?.profile_preferences?.show_stats,
    user?.profile_preferences?.use_google_avatar,
  ]);

  const { data: collection = [] } = useQuery({
    queryKey: ["collection"],
    queryFn: () => entities.CollectionCard.list("-created_date", 500),
  });

  const { data: wishlist = [] } = useQuery({
    queryKey: ["wishlist"],
    queryFn: () => entities.WishlistCard.list("-created_date", 200),
  });

  const { data: decks = [] } = useQuery({
    queryKey: ["decks"],
    queryFn: () => entities.Deck.list("-created_date", 50),
  });

  const { data: purchases = [] } = useQuery({
    queryKey: ["purchases"],
    queryFn: () => entities.Purchase.list("-created_date", 500),
  });

  const displayName = getUserDisplayName(user);
  const avatarUrl = getUserAvatarUrl(user);
  const avatarInitial = getUserAvatarInitial(user);
  const hasCustomAvatar = Boolean(user?.custom_avatar_url);

  const accountCreatedAt = user?.created_at
    ? new Date(user.created_at)
    : null;
  const accountCreatedLabel =
    accountCreatedAt && !Number.isNaN(accountCreatedAt.getTime())
      ? new Intl.DateTimeFormat("pt-BR", {
          day: "2-digit",
          month: "long",
          year: "numeric",
        }).format(accountCreatedAt)
      : "Não disponível";

  const totalCards = collection.reduce(
    (sum, c) => sum + (c.quantity || 1),
    0
  );
  const totalValue = collection.reduce(
    (sum, c) => sum + (c.current_price || 0) * (c.quantity || 1),
    0
  );
  const totalSpent = purchases.reduce(
    (sum, p) => sum + (p.amount || 0),
    0
  );
  const wishlistPending = wishlist.filter((w) => !w.is_purchased).length;

  const handleSaveNickname = async () => {
    const nickname = nicknameDraft.trim();

    if (!nickname) {
      toast({ title: "Apelido obrigatório", description: "Digite um apelido antes de salvar.", variant: "destructive" });
      return;
    }

    if (nickname.length > 30) {
      toast({ title: "Apelido muito longo", description: "O apelido deve ter no máximo 30 caracteres.", variant: "destructive" });
      return;
    }

    setIsSavingNickname(true);
    try {
      await updateProfile({ nickname });
      setIsEditingNickname(false);
      toast({ title: "Apelido atualizado", description: "Seu novo apelido já aparece na Home e no Perfil." });
    } catch (error) {
      console.error("Erro ao atualizar apelido:", error);
      toast({ title: "Não foi possível atualizar", description: error?.message || "Tente novamente.", variant: "destructive" });
    } finally {
      setIsSavingNickname(false);
    }
  };

  const handleCancelNickname = () => {
    setNicknameDraft(user?.nickname || "");
    setIsEditingNickname(false);
  };

  const handleSaveBio = async () => {
    const bio = bioDraft.trim();

    if (bio.length > 160) {
      toast({
        title: "Descrição muito longa",
        description: "A bio deve ter no máximo 160 caracteres.",
        variant: "destructive",
      });
      return;
    }

    setIsSavingBio(true);
    try {
      await updateProfile({ bio });
      setIsEditingBio(false);
      toast({
        title: "Bio atualizada",
        description: "Sua descrição foi salva no perfil.",
      });
    } catch (error) {
      console.error("Erro ao atualizar bio:", error);
      toast({
        title: "Não foi possível salvar a bio",
        description: error?.message || "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setIsSavingBio(false);
    }
  };

  const handleCancelBio = () => {
    setBioDraft(user?.bio || "");
    setIsEditingBio(false);
  };

  const handleAvatarSelected = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

    if (!allowedTypes.includes(file.type)) {
      toast({
        title: "Formato não permitido",
        description: "Escolha uma imagem JPG, PNG ou WebP.",
        variant: "destructive",
      });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast({
        title: "Imagem muito grande",
        description: "Escolha uma imagem de até 5 MB.",
        variant: "destructive",
      });
      return;
    }

    if (!user?.id) {
      toast({
        title: "Sessão não encontrada",
        description: "Entre novamente na sua conta e tente outra vez.",
        variant: "destructive",
      });
      return;
    }

    setIsUploadingAvatar(true);

    try {
      const filePath = `${user.id}/avatar`;
      const { error: uploadError } = await supabase.storage
        .from("profile-avatars")
        .upload(filePath, file, {
          cacheControl: "0",
          upsert: true,
          contentType: file.type,
        });

      if (uploadError) throw uploadError;

      const { data: publicData } = supabase.storage
        .from("profile-avatars")
        .getPublicUrl(filePath);

      if (!publicData?.publicUrl) {
        throw new Error("Não foi possível obter o endereço da foto.");
      }

      const nextAvatarUrl = `${publicData.publicUrl}?v=${Date.now()}`;
      await updateProfile({ avatar_url: nextAvatarUrl });

      toast({
        title: "Foto atualizada",
        description: "Sua foto já aparece na Home e no Perfil.",
      });
    } catch (error) {
      console.error("Erro ao enviar foto de perfil:", error);
      toast({
        title: "Não foi possível atualizar a foto",
        description: error?.message || "Verifique sua conexão e tente novamente.",
        variant: "destructive",
      });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!user?.id || !hasCustomAvatar) return;

    setIsRemovingAvatar(true);
    try {
      // Primeiro remove a referência do perfil; depois tenta apagar o arquivo do Storage.
      await updateProfile({ avatar_url: "" });

      const { error: removeError } = await supabase.storage
        .from("profile-avatars")
        .remove([`${user.id}/avatar`]);

      if (removeError) {
        console.error("A foto saiu do perfil, mas o arquivo não foi removido:", removeError);
        toast({
          title: "Foto removida do perfil",
          description: "A imagem deixou de aparecer, mas o arquivo antigo não pôde ser apagado do Storage.",
          variant: "destructive",
        });
      } else {
        toast({
          title: "Foto removida",
          description: "Seu avatar voltou à foto do Google ou à inicial do apelido.",
        });
      }
    } catch (error) {
      console.error("Erro ao remover foto de perfil:", error);
      toast({
        title: "Não foi possível remover a foto",
        description: error?.message || "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setIsRemovingAvatar(false);
    }
  };

  const handlePreferenceChange = async (key, value) => {
    setIsSavingPreferences(true);
    try {
      await updateProfile({ profile_preferences: { [key]: value } });
      if (key === "show_stats") setShowStats(value);
      if (key === "use_google_avatar") setUseGoogleAvatar(value);
      toast({
        title: "Preferência salva",
        description: "Sua configuração foi atualizada.",
      });
    } catch (error) {
      console.error("Erro ao salvar preferência:", error);
      toast({
        title: "Não foi possível salvar",
        description: error?.message || "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setIsSavingPreferences(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
    } catch (error) {
      console.error("Erro ao sair da conta:", error);
      toast({ title: "Erro ao sair da conta", description: "Tente novamente.", variant: "destructive" });
    }
  };

  return (
    <div className="px-4 pt-6 pb-24 max-w-2xl mx-auto space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass rounded-2xl p-5 flex flex-col items-center text-center"
      >
        <Avatar className="h-24 w-24 border-2 border-primary/50 glow-purple mb-3">
          <AvatarImage src={avatarUrl} alt={`Foto de ${displayName}`} />
          <AvatarFallback className="bg-gradient-to-br from-primary via-neon-blue to-gold text-white font-display text-3xl font-bold">
            {avatarInitial}
          </AvatarFallback>
        </Avatar>

        <input
          ref={avatarInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleAvatarSelected}
          disabled={isUploadingAvatar || isRemovingAvatar}
        />
        <div className="flex flex-wrap justify-center gap-2 mb-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-2"
            disabled={isUploadingAvatar || isRemovingAvatar}
            onClick={() => avatarInputRef.current?.click()}
          >
            {isUploadingAvatar ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4" />
            )}
            {isUploadingAvatar ? "Enviando foto..." : "Alterar foto"}
          </Button>

          {hasCustomAvatar && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2 text-destructive hover:text-destructive"
              disabled={isUploadingAvatar || isRemovingAvatar}
              onClick={handleRemoveAvatar}
            >
              {isRemovingAvatar ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )}
              {isRemovingAvatar ? "Removendo..." : "Remover foto"}
            </Button>
          )}
        </div>

        <h1 className="font-display text-lg font-bold text-foreground">
          {displayName}
        </h1>
        <p className="text-sm text-muted-foreground font-body mt-1">
          {user?.email || ""}
        </p>
        <p className="text-xs text-muted-foreground font-body mt-2">
          Perfil da sua conta Millennium Collection
        </p>
      </motion.div>

      <section className="glass rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">Meu apelido</h2>
            <p className="text-xs text-muted-foreground mt-1">
              Esse nome aparece na Home e no seu Perfil.
            </p>
          </div>
          {!isEditingNickname && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsEditingNickname(true)}
              className="shrink-0 gap-2"
            >
              <Pencil className="w-3.5 h-3.5" />
              Editar
            </Button>
          )}
        </div>

        {isEditingNickname ? (
          <div className="space-y-3">
            <label className="text-xs text-muted-foreground" htmlFor="profile-nickname">
              Apelido (até 30 caracteres)
            </label>
            <Input
              id="profile-nickname"
              value={nicknameDraft}
              onChange={(event) => setNicknameDraft(event.target.value)}
              placeholder="Ex.: Duelista, Leo, Colecionador..."
              maxLength={30}
              autoComplete="nickname"
              disabled={isSavingNickname}
              className="bg-secondary/70 border-border/50"
            />
            <div className="flex gap-2">
              <Button
                type="button"
                onClick={handleSaveNickname}
                disabled={isSavingNickname || !nicknameDraft.trim()}
                className="flex-1 gap-2"
              >
                {isSavingNickname ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Salvar apelido
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleCancelNickname}
                disabled={isSavingNickname}
                className="gap-2"
              >
                <X className="w-4 h-4" />
                Cancelar
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-lg bg-secondary/50 px-3 py-2">
            <span className="text-sm text-foreground flex-1 truncate">
              {user?.nickname || "Nenhum apelido definido"}
            </span>
          </div>
        )}
      </section>

      <section className="glass rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">Sobre mim</h2>
            <p className="text-xs text-muted-foreground mt-1">
              Escreva uma pequena apresentação (até 160 caracteres).
            </p>
          </div>
          {!isEditingBio && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsEditingBio(true)}
              className="shrink-0 gap-2"
            >
              <Pencil className="w-3.5 h-3.5" />
              Editar
            </Button>
          )}
        </div>

        {isEditingBio ? (
          <div className="space-y-3">
            <textarea
              id="profile-bio"
              value={bioDraft}
              onChange={(event) => setBioDraft(event.target.value)}
              maxLength={160}
              rows={3}
              placeholder="Ex.: Colecionador de Yu-Gi-Oh! e duelista nas horas vagas."
              disabled={isSavingBio}
              className="w-full resize-none rounded-lg bg-secondary/70 border border-border/50 p-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">{bioDraft.length}/160</span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  onClick={handleSaveBio}
                  disabled={isSavingBio}
                  className="gap-2"
                >
                  {isSavingBio ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  Salvar bio
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCancelBio}
                  disabled={isSavingBio}
                  className="gap-2"
                >
                  <X className="w-4 h-4" />
                  Cancelar
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-foreground whitespace-pre-wrap break-words rounded-lg bg-secondary/50 px-3 py-3">
            {user?.bio || "Você ainda não adicionou uma apresentação."}
          </p>
        )}
      </section>

      <section className="glass rounded-xl p-4 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
          <CalendarDays className="w-5 h-5 text-primary" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">Membro desde</h2>
          <p className="text-sm text-muted-foreground">{accountCreatedLabel}</p>
        </div>
      </section>

      <section className="glass rounded-xl p-4 space-y-4">
        <div className="flex items-center gap-2">
          <Settings2 className="w-4 h-4 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">Preferências</h2>
        </div>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <span className="min-w-0">
            <span className="block text-sm text-foreground">Mostrar estatísticas</span>
            <span className="block text-xs text-muted-foreground mt-1">
              Exibe ou oculta os cartões de estatísticas neste Perfil.
            </span>
          </span>
          <input
            type="checkbox"
            checked={showStats}
            disabled={isSavingPreferences}
            onChange={(event) => handlePreferenceChange("show_stats", event.target.checked)}
            className="h-5 w-5 shrink-0 accent-primary"
          />
        </label>

        <div className="border-t border-border/40" />

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <span className="min-w-0">
            <span className="block text-sm text-foreground">Usar foto do Google</span>
            <span className="block text-xs text-muted-foreground mt-1">
              Usa a foto da conta Google quando você não tiver uma foto personalizada.
            </span>
          </span>
          <input
            type="checkbox"
            checked={useGoogleAvatar}
            disabled={isSavingPreferences}
            onChange={(event) => handlePreferenceChange("use_google_avatar", event.target.checked)}
            className="h-5 w-5 shrink-0 accent-primary"
          />
        </label>
      </section>

      {showStats && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="grid grid-cols-2 gap-3"
        >
          <StatCard
            title="Total Cartas"
            value={totalCards}
            icon={Layers}
            glowClass="glow-purple"
            iconColor="text-primary"
          />
          <StatCard
            title="Valor Coleção"
            value={`R$ ${totalValue.toFixed(2)}`}
            icon={DollarSign}
            glowClass="glow-gold"
            iconColor="text-gold"
          />
          <StatCard
            title="Total Gasto"
            value={`R$ ${totalSpent.toFixed(2)}`}
            icon={DollarSign}
            glowClass="glow-blue"
            iconColor="text-neon-blue"
          />
          <StatCard
            title="Wishlist Pendente"
            value={wishlistPending}
            icon={Star}
            glowClass="glow-gold"
            iconColor="text-gold"
          />
          <StatCard
            title="Decks"
            value={decks.length}
            icon={BookOpen}
            glowClass="glow-blue"
            iconColor="text-neon-blue"
          />
          <StatCard
            title="Compras"
            value={purchases.length}
            icon={DollarSign}
            glowClass="glow-purple"
            iconColor="text-primary"
          />
        </motion.div>
      )}

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
      >
        <h2 className="font-display text-sm font-semibold mb-3 text-muted-foreground uppercase tracking-wider">
          Minha conta
        </h2>

        <Link
          to="/history"
          className="glass rounded-xl p-4 flex items-center gap-3 mb-3 hover:border-primary/40 transition-colors"
        >
          <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
            <History className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">Histórico de atividades</p>
            <p className="text-xs text-muted-foreground">
              Veja alterações na coleção, compras, decks e metas
            </p>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground" />
        </Link>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
      >
        <Button
          onClick={handleLogout}
          variant="outline"
          className="w-full border-border/50 text-muted-foreground hover:text-destructive hover:border-destructive/30 gap-2"
        >
          <LogOut className="w-4 h-4" />
          Trocar conta / Sair
        </Button>
        <p className="text-xs text-muted-foreground text-center mt-2">
          Você será desconectado e poderá entrar com outro e-mail.
        </p>
      </motion.div>
    </div>
  );
}
