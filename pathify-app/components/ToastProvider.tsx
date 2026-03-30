import React, { createContext, useContext, useState, useCallback } from "react";
import { 
  View, 
  Text, 
  StyleSheet, 
  Animated, 
  Dimensions,
  TouchableOpacity
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { THEME } from "@/constants/Theme";

const { width } = Dimensions.get("window");

type ToastType = "success" | "error" | "info";

interface ToastAction {
  label: string;
  onPress: () => void;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType, action?: ToastAction) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within a ToastProvider");
  return context;
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [message, setMessage] = useState("");
  const [type, setType] = useState<ToastType>("info");
  const [action, setAction] = useState<ToastAction | undefined>(undefined);
  const [visible, setVisible] = useState(false);
  const fadeAnim = useState(new Animated.Value(0))[0];
  const slideAnim = useState(new Animated.Value(-100))[0];

  const showToast = useCallback((msg: string, t: ToastType = "info", act?: ToastAction) => {
    setMessage(msg);
    setType(t);
    setAction(act);
    setVisible(true);

    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.spring(slideAnim, {
        toValue: 50,
        useNativeDriver: true,
      }),
    ]).start();

    setTimeout(() => {
      hideToast();
    }, 3000);
  }, []);

  const hideToast = useCallback(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: -100,
        duration: 300,
        useNativeDriver: true,
      }),
    ]).start(() => setVisible(false));
  }, []);

  const getIcon = () => {
    switch (type) {
      case "success": return "checkmark-circle";
      case "error": return "alert-circle";
      default: return "information-circle";
    }
  };

  const getBgColor = () => {
    switch (type) {
      case "success": return THEME.success;
      case "error": return THEME.error;
      default: return THEME.primary;
    }
  };

  const contextValue = React.useMemo(() => ({ showToast }), [showToast]);
  
  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      {visible && (
        <Animated.View 
          style={[
            styles.toastContainer, 
            { 
              opacity: fadeAnim, 
              transform: [{ translateY: slideAnim }],
              backgroundColor: getBgColor()
            }
          ]}
        >
          <Ionicons name={getIcon()} size={20} color="white" />
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.toastText}>{message}</Text>
          </View>
          {action && (
            <TouchableOpacity 
              style={styles.actionBtn} 
              onPress={() => {
                action.onPress();
                hideToast();
              }}
            >
              <Text style={styles.actionText}>{action.label}</Text>
            </TouchableOpacity>
          )}
        </Animated.View>
      )}
    </ToastContext.Provider>
  );
};

const styles = StyleSheet.create({
  toastContainer: {
    position: "absolute",
    top: 0,
    left: 20,
    right: 20,
    padding: 16,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    shadowColor: THEME.on_surface,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 10,
    zIndex: 9999,
  },
  toastText: {
    color: "white",
    fontSize: 14,
    fontWeight: "600",
  },
  actionBtn: {
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    marginLeft: 10,
  },
  actionText: {
    color: "white",
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
  },
});
