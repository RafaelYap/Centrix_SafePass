import { colors as designColors, statusColors } from "../theme/tokens";
// styles/CampusMapStyles.js (Simplified)
import { StyleSheet, Platform, Dimensions } from "react-native";

const { width } = Dimensions.get("window");
const isWeb = Platform.OS === "web";

export default StyleSheet.create({
  mapContainer: {
    backgroundColor: designColors.surface,
    borderRadius: 20,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
      },
      android: { elevation: 3 },
      web: { boxShadow: "0px 4px 12px rgba(0,0,0,0.05)" },
    }),
  },

  darkMapSurface: {
    backgroundColor: "rgba(15, 23, 42, 1)",
    borderColor: "rgba(148, 163, 184, 0.24)",
  },
  darkMapCanvas: {
    backgroundColor: "rgba(10, 19, 34, 1)",
  },
  darkMapText: {
    color: "rgba(226, 232, 240, 1)",
  },
  darkMapButton: {
    backgroundColor: "rgba(30, 41, 59, 1)",
    borderColor: "rgba(148, 163, 184, 0.28)",
  },
  roomDirectory: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
    flexShrink: 0,
  },
  roomDirectoryTitle: {
    color: designColors.ink,
    fontSize: 12,
    fontWeight: "600",
  },
  roomDirectoryList: {
    alignItems: "center",
    gap: 6,
  },
  roomDirectoryButton: {
    backgroundColor: designColors.surface,
    borderColor: designColors.line,
    borderWidth: 1,
    borderRadius: 7,
    minHeight: 36,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
  roomDirectoryButtonSelected: {
    borderColor: designColors.runway,
    borderWidth: 2,
  },
  roomDirectoryText: {
    color: designColors.ink,
    fontSize: 12,
    fontWeight: "500",
  },

  mapContainerFullscreen: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 0,
    borderWidth: 0,
    zIndex: 1000,
  },

  floorNavigationScroll: {
    flexDirection: "row",
    flexGrow: 0,
    flexShrink: 0,
    backgroundColor: "#F9FAFB",
  },

  floorNavigation: {
    flexDirection: "row",
    padding: 12,
    gap: 8,
  },

  floorButton: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: designColors.surface,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    gap: 6,
    ...Platform.select({
      web: {
        cursor: "pointer",
        transition: "all 0.2s ease",
        ":hover": {
          backgroundColor: "#F3F4F6",
        },
      },
    }),
  },

  floorButtonActive: {
    backgroundColor: designColors.runway,
    borderColor: designColors.runway,
  },

  floorButtonText: {
    fontSize: 12,
    fontWeight: "600",
    color: designColors.muted,
  },

  floorButtonTextActive: {
    color: designColors.surface,
  },

  mapCanvas: {
    position: "relative",
    width: "100%",
    minHeight: 500,
    overflow: "hidden",
    backgroundColor: "transparent",
    ...Platform.select({
      web: {
        touchAction: "none",
        cursor: "grab",
      },
    }),
  },

  mapCanvasFullscreen: {
    flex: 1,
    minHeight: 0,
  },

  mapZoomLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: 500,
    alignItems: "center",
    justifyContent: "center",
  },

  floorPlanStage: {
    position: "relative",
    width: "100%",
    maxHeight: "100%",
    overflow: "visible",
  },

  floorPlanImage: {
    width: "100%",
    height: "100%",
    position: "absolute",
    top: 0,
    left: 0,
  },

  groundStairTreads: {
    position: "absolute",
    left: "23.3%",
    top: "23.5%",
    width: "5.1%",
    height: "7%",
    flexDirection: "row",
    backgroundColor: statusColors.success.surface,
    borderColor: designColors.muted,
    borderWidth: 1,
  },

  groundStairTread: {
    flex: 1,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: designColors.muted,
  },

  fallbackMapStage: {
    width: "100%",
    height: "100%",
  },

  floorPlanPlaceholder: {
    width: "100%",
    minHeight: 500,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F9FAFB",
  },

  floorPlanContent: {
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },

  floorPlanTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "#1F2937",
    marginTop: 16,
    marginBottom: 8,
  },

  floorPlanSubtitle: {
    fontSize: 14,
    color: "#6B7280",
    marginBottom: 16,
  },

  floorPlanFeatures: {
    flexDirection: "row",
    gap: 16,
    marginTop: 8,
  },

  featureItem: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: designColors.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 6,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2,
      },
      android: { elevation: 1 },
      web: { boxShadow: "0px 1px 2px rgba(0,0,0,0.05)" },
    }),
  },

  featureText: {
    fontSize: 12,
    color: "#4B5563",
    fontWeight: "500",
  },

  visitorMarker: {
    position: "absolute",
    width: 24,
    height: 24,
    zIndex: 10,
  },

  visitorMarkerDot: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 4,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: designColors.surface,
    alignItems: "center",
    justifyContent: "center",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.2,
        shadowRadius: 4,
      },
      android: { elevation: 4 },
      web: { boxShadow: "0px 2px 8px rgba(0,0,0,0.15)" },
    }),
  },

  visitorMarkerDotCluster: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },

  visitorMarkerDotSelf: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 1.5,
    borderColor: designColors.surface,
  },

  visitorMarkerSelfLabel: {
    position: "absolute",
    top: 11,
    left: -10,
    minWidth: 28,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(15, 23, 42, 0.84)",
    alignItems: "center",
    zIndex: 12,
  },

  visitorMarkerSelfLabelText: {
    fontSize: 8,
    fontWeight: "900",
    color: designColors.surface,
  },

  mapZoomLayerFullscreen: {
    minHeight: 0,
  },

  visitorMarkerCountText: {
    fontSize: 8.5,
    fontWeight: "900",
    color: designColors.surface,
    lineHeight: 11,
  },

  visitorMarkerPulse: {
    position: "absolute",
    width: 30,
    height: 30,
    borderRadius: 15,
    top: -5,
    left: -5,
  },

  visitorMarkerSourceBadge: {
    position: "absolute",
    right: -13,
    bottom: -13,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    backgroundColor: designColors.surface,
    justifyContent: "center",
    alignItems: "center",
  },

  visitorMarkerSourceText: {
    fontSize: 8,
    fontWeight: "900",
  },

  destinationMarker: {
    position: "absolute",
    alignItems: "center",
    zIndex: 18,
    transform: [{ translateX: -13 }, { translateY: -28 }],
  },

  destinationMarkerPulse: {
    position: "absolute",
    top: 5,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(10, 61, 145, 0.16)",
  },

  destinationMarkerPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: designColors.runway,
    borderWidth: 2,
    borderColor: designColors.surface,
    ...Platform.select({
      ios: {
        shadowColor: designColors.ink,
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.2,
        shadowRadius: 10,
      },
      android: { elevation: 5 },
      web: { boxShadow: "0px 8px 20px rgba(15, 23, 42, 0.22)" },
    }),
  },

  destinationMarkerLabel: {
    marginTop: 4,
    maxWidth: 110,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: designColors.surface,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },

  destinationMarkerLabelText: {
    fontSize: 9,
    fontWeight: "800",
    color: designColors.runway,
  },

  routeGuideLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 12,
  },

  routeGuideSegment: {
    position: "absolute",
    height: 4,
    borderRadius: 999,
    backgroundColor: designColors.runway,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.82)",
  },

  routeGuideSegmentVertical: {
    width: 4,
  },

  routeStartMarker: {
    position: "absolute",
    transform: [{ translateX: -18 }, { translateY: -18 }],
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: designColors.surface,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    zIndex: 14,
  },

  routeStartMarkerText: {
    fontSize: 9,
    fontWeight: "900",
    color: designColors.runway,
  },

  // A small note in the corner: the floor plan stays visible and usable behind it.
  mapEmptyState: {
    position: "absolute",
    left: 12,
    bottom: 12,
    right: 12,
    alignItems: "flex-start",
    zIndex: 12,
  },

  mapEmptyStateCard: {
    maxWidth: 300,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: designColors.surface,
    borderWidth: 1,
    borderColor: designColors.line,
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 10,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.1,
        shadowRadius: 18,
      },
      android: { elevation: 4 },
      web: { boxShadow: "0px 10px 24px rgba(15, 23, 42, 0.12)" },
    }),
  },

  mapEmptyStateIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: designColors.paper,
    justifyContent: "center",
    alignItems: "center",
  },

  mapEmptyStateCopy: {
    flexShrink: 1,
  },

  mapEmptyStateTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: designColors.ink,
  },

  mapEmptyStateText: {
    fontSize: 12,
    lineHeight: 16,
    color: designColors.muted,
  },

  mapWheelHint: {
    position: "absolute",
    top: 18,
    alignSelf: "center",
    backgroundColor: designColors.night,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    zIndex: 21,
  },

  mapWheelHintText: {
    fontSize: 12,
    fontWeight: "700",
    color: designColors.onNight,
  },

  officeLabel: {
    position: "absolute",
    backgroundColor: designColors.runway,
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 4,
    maxWidth: 96,
    zIndex: 5,
    ...Platform.select({
      web: {
        cursor: "pointer",
        transition: "all 0.2s ease",
        ":hover": {
          transform: "scale(1.05)",
        },
      },
    }),
  },

  officeLabelContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
  },

  officeLabelText: {
    fontSize: 10,
    fontWeight: "600",
    color: designColors.surface,
    flexShrink: 1,
  },

  mapTextLabel: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
    zIndex: 6,
  },

  mapTextLabelEmphasis: {
    zIndex: 7,
  },

  mapTextLabelText: {
    width: "100%",
    fontSize: 6,
    lineHeight: 7,
    fontWeight: "600",
    color: "#111827",
    textAlign: "center",
    includeFontPadding: false,
    ...Platform.select({
      web: {
        textShadow: "0px 1px 2px rgba(255, 255, 255, 0.95)",
      },
      default: {
        textShadowColor: "rgba(255, 255, 255, 0.95)",
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 2,
      },
    }),
  },

  mapControls: {
    position: "absolute",
    top: 16,
    right: 16,
    flexDirection: "row",
    gap: 6,
    padding: 5,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.92)",
    borderWidth: 1,
    borderColor: "rgba(203, 213, 225, 0.9)",
    zIndex: 20,
    ...Platform.select({
      web: { boxShadow: "0px 8px 18px rgba(15,23,42,0.12)" },
      android: { elevation: 3 },
      ios: {
        shadowColor: designColors.ink,
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.12,
        shadowRadius: 18,
      },
    }),
  },

  mapControlButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#EEF5FF",
    justifyContent: "center",
    alignItems: "center",
    ...Platform.select({
      web: {
        cursor: "pointer",
        transition: "all 0.2s ease",
        ":hover": {
          backgroundColor: "#DBEAFE",
          transform: "scale(1.05)",
        },
      },
    }),
  },

  mapControlButtonPrimary: {
    backgroundColor: designColors.runway,
  },

  mapControlButtonDisabled: {
    opacity: 0.45,
  },

  activeVisitorsBadge: {
    position: "absolute",
    bottom: 12,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 6,
    zIndex: 20,
  },

  activeVisitorsBadgeText: {
    fontSize: 12,
    fontWeight: "600",
    color: designColors.surface,
  },

  zoomLevelBadge: {
    position: "absolute",
    bottom: 12,
    left: 16,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    zIndex: 20,
  },

  zoomLevelText: {
    fontSize: 11,
    fontWeight: "800",
    color: designColors.surface,
  },

  floorLegend: {
    marginHorizontal: 16,
    marginVertical: 6,
    maxWidth: 520,
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: designColors.line,
  },

  floorLegendTitle: {
    fontSize: 11,
    fontWeight: "900",
    color: designColors.ink,
    marginBottom: 8,
    textTransform: "uppercase",
  },

  floorLegendItems: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },

  floorLegendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },

  floorLegendColor: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },

  floorLegendText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#334155",
  },

  hoverCard: {
    position: "absolute",
    bottom: 30,
    left: -60,
    width: 220,
    backgroundColor: designColors.surface,
    borderRadius: 12,
    padding: 12,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 12,
      },
      android: { elevation: 8 },
      web: { boxShadow: "0px 4px 16px rgba(0,0,0,0.12)" },
    }),
    zIndex: 100,
  },

  hoverCardWide: {
    width: 420,
    left: -190,
  },

  hoverCardGroupTitle: {
    fontSize: 11,
    fontWeight: "800",
    color: "#64748B",
    marginBottom: 8,
    textTransform: "uppercase",
  },

  hoverVisitorGrid: {
    flexDirection: "row",
    gap: 8,
  },

  hoverVisitorTile: {
    flex: 1,
    minWidth: 0,
    padding: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 10,
    backgroundColor: "#F8FBFE",
  },

  hoverCardHeader: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 10,
  },

  hoverCardImage: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },

  hoverCardImagePlaceholder: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#F3F4F6",
    justifyContent: "center",
    alignItems: "center",
  },

  hoverCardInfo: {
    flex: 1,
  },

  hoverCardName: {
    fontSize: 14,
    fontWeight: "700",
    color: "#1F2937",
    marginBottom: 2,
  },

  hoverCardPurpose: {
    fontSize: 11,
    color: "#6B7280",
    marginBottom: 4,
  },

  hoverCardBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },

  hoverCardBadgeText: {
    fontSize: 8,
    fontWeight: "600",
  },

  hoverCardDetails: {
    gap: 6,
    marginBottom: 10,
  },

  hoverCardDetail: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },

  hoverCardDetailText: {
    fontSize: 11,
    color: "#4B5563",
  },

  hoverCardButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#DC2626",
    paddingVertical: 6,
    borderRadius: 8,
    gap: 6,
    ...Platform.select({
      web: {
        cursor: "pointer",
        transition: "all 0.2s ease",
        ":hover": {
          backgroundColor: "#B91C1C",
        },
      },
    }),
  },

  hoverCardButtonText: {
    fontSize: 11,
    fontWeight: "600",
    color: designColors.surface,
  },
});
