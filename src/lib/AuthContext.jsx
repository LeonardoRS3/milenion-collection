import React, {
  createContext,
  useState,
  useContext,
  useEffect,
  useCallback,
} from "react";
import { supabase } from "@/api/supabaseClient";
import { queryClientInstance } from "@/lib/query-client";

const AuthContext = createContext();

const normalizeUser = (user) => {
  if (!user) return null;

  const metadata = user.user_metadata || {};
  const profilePreferences = {
    show_stats: metadata.profile_preferences?.show_stats !== false,
    use_google_avatar: metadata.profile_preferences?.use_google_avatar !== false,
  };
  const customAvatarUrl = metadata.avatar_url || "";
  const googleAvatarUrl = profilePreferences.use_google_avatar
    ? metadata.picture || metadata.avatar || metadata.photo_url || ""
    : "";

  return {
    ...metadata,
    id: user.id,
    email: user.email || "",
    created_at: user.created_at || null,
    full_name: metadata.full_name || metadata.name || "",
    nickname: metadata.nickname || "",
    bio: metadata.bio || "",
    custom_avatar_url: customAvatarUrl,
    profile_preferences: profilePreferences,
    avatar_url: customAvatarUrl || googleAvatarUrl,
  };
};

// Use as mesmas regras de nome e foto na Home e no Perfil.
export const getUserDisplayName = (user) => {
  const nickname = user?.nickname?.trim();
  const fullName = user?.full_name?.trim();
  const name = user?.name?.trim();

  return nickname || fullName || name || "Colecionador";
};

export const getUserAvatarUrl = (user) => {
  if (user?.custom_avatar_url) return user.custom_avatar_url;
  if (user?.profile_preferences?.use_google_avatar === false) return "";
  return user?.avatar_url || user?.picture || user?.avatar || user?.photo_url || "";
};

export const getUserAvatarInitial = (user) =>
  getUserDisplayName(user).charAt(0).toLocaleUpperCase("pt-BR") || "C";

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLoadingPublicSettings] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [appPublicSettings] = useState(null);

  const checkUserAuth = useCallback(async () => {
    setIsLoadingAuth(true);

    try {
      const { data, error } = await supabase.auth.getUser();
      if (error) throw error;

      const currentUser = normalizeUser(data.user);
      setUser(currentUser);
      setIsAuthenticated(!!currentUser);
      setAuthError(null);
    } catch (error) {
      console.error("Erro ao verificar autenticação:", error);
      setUser(null);
      setIsAuthenticated(false);
      setAuthError(null);
    } finally {
      setIsLoadingAuth(false);
      setAuthChecked(true);
    }
  }, []);

  const checkAppState = useCallback(async () => {
    await checkUserAuth();
  }, [checkUserAuth]);

  useEffect(() => {
    let mounted = true;

    checkUserAuth();

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!mounted) return;

        const nextUser = normalizeUser(session?.user || null);

        if (event === "SIGNED_OUT") {
          queryClientInstance.clear();
        }

        setUser(nextUser);
        setIsAuthenticated(!!nextUser);
        setAuthChecked(true);
        setIsLoadingAuth(false);
      }
    );

    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, [checkUserAuth]);

  const updateProfile = useCallback(async (updates = {}) => {
    const { data: currentData, error: currentError } =
      await supabase.auth.getUser();

    if (currentError) throw currentError;
    if (!currentData.user) {
      throw new Error("Nenhum usuário está conectado.");
    }

    const currentMetadata = currentData.user.user_metadata || {};
    const safeUpdates = {};

    if (Object.prototype.hasOwnProperty.call(updates, "nickname")) {
      safeUpdates.nickname = String(updates.nickname || "").trim();
    }

    if (Object.prototype.hasOwnProperty.call(updates, "full_name")) {
      safeUpdates.full_name = String(updates.full_name || "").trim();
    }

    if (Object.prototype.hasOwnProperty.call(updates, "avatar_url")) {
      safeUpdates.avatar_url = String(updates.avatar_url || "").trim();
    }

    if (Object.prototype.hasOwnProperty.call(updates, "bio")) {
      const bio = String(updates.bio || "").trim();
      if (bio.length > 160) {
        throw new Error("A bio deve ter no máximo 160 caracteres.");
      }
      safeUpdates.bio = bio;
    }

    if (Object.prototype.hasOwnProperty.call(updates, "profile_preferences")) {
      const requestedPreferences = updates.profile_preferences || {};
      const safePreferences = {
        ...(currentMetadata.profile_preferences || {}),
      };

      if (Object.prototype.hasOwnProperty.call(requestedPreferences, "show_stats")) {
        safePreferences.show_stats = Boolean(requestedPreferences.show_stats);
      }

      if (Object.prototype.hasOwnProperty.call(requestedPreferences, "use_google_avatar")) {
        safePreferences.use_google_avatar = Boolean(requestedPreferences.use_google_avatar);
      }

      safeUpdates.profile_preferences = safePreferences;
    }

    const { data, error } = await supabase.auth.updateUser({
      data: {
        ...currentMetadata,
        ...safeUpdates,
      },
    });

    if (error) throw error;
    if (!data.user) {
      throw new Error("O Supabase não retornou os dados atualizados.");
    }

    const updatedUser = normalizeUser(data.user);
    setUser(updatedUser);
    setIsAuthenticated(true);
    return updatedUser;
  }, []);

  const logout = async (shouldRedirect = true) => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;

    queryClientInstance.clear();
    setUser(null);
    setIsAuthenticated(false);

    if (shouldRedirect) {
      window.location.href = "/login";
    }
  };

  const navigateToLogin = () => {
    window.location.href = "/login";
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLoadingAuth,
        isLoadingPublicSettings,
        authError,
        appPublicSettings,
        authChecked,
        logout,
        updateProfile,
        navigateToLogin,
        checkUserAuth,
        checkAppState,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }

  return context;
};
