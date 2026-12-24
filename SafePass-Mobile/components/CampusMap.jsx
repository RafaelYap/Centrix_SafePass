import { MONITORING_MAP_BLUEPRINTS } from "../utils/monitoringMapConfig";
import { colors as designColors, statusColors } from "../theme/tokens";
// components/CampusMap.jsx (Simplified - No Demo Data)
import React, { useRef, useState, useEffect, useMemo } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Platform,
  Animated,
  Image,
  PanResponder,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import styles from "../styles/CampusMapStyles";
import CampusFloorDetails from "./CampusFloorDetails";
import { getAnchoredMapPan, getMapCoordinates, getMapZoomOffset, getWheelZoomFactor, layoutCheckpointLabels } from "../utils/checkpointMap";

const TRACKING_FRESHNESS = {
  LIVE: "live",
  RECENT: "recent",
  AGING: "aging",
  STALE: "stale",
};

const FLOOR_BLUEPRINT_ASPECT_RATIOS = {
  ground: 940 / 280,
  first: 940 / 280,
  mezzanine: 940 / 280,
  second: 940 / 280,
  third: 940 / 280,
};

const getCompactOfficeLabel = (label, maxLength = 16) => {
  const normalizedLabel = String(label || "").trim();
  if (normalizedLabel.length <= maxLength) {
    return normalizedLabel;
  }

  return `${normalizedLabel.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
};

const AnimatedTouchableOpacity = Animated.createAnimatedComponent(TouchableOpacity);

const MapPressable = ({ children, style, onPress, disabled = false, ...props }) => {
  const pressAnim = useRef(new Animated.Value(1)).current;

  const animatePress = (toValue, duration = 120) => {
    Animated.timing(pressAnim, {
      toValue,
      duration,
      useNativeDriver: Platform.OS !== "web",
    }).start();
  };

  return (
    <AnimatedTouchableOpacity
      {...props}
      disabled={disabled}
      accessibilityRole={props.accessibilityRole || "button"}
      activeOpacity={0.88}
      style={[style, { transform: [{ scale: pressAnim }] }]}
      onPress={onPress}
      onPressIn={() => !disabled && animatePress(0.96, 80)}
      onPressOut={() => !disabled && animatePress(1, 130)}
    >
      {children}
    </AnimatedTouchableOpacity>
  );
};

const CampusMap = ({
  visitors = [],
  floors = [],
  offices = [],
  selectedFloor = "ground",
  selectedOffice = "all",
  destinationMarkers = [],
  showVisitorMarkers = true,
  showActiveVisitorsBadge = true,
  onVisitorHover,
  onVisitorLeave,
  onVisitorSelect,
  hoveredVisitor,
  renderHoverCard,
  fullscreen = false,
  darkMap = false,
  initialScale = 1,
  mapBlueprints = null,
  mapLabels = {},
  officePositions = {}, 
  onFloorChange,
  showFloorNavigation = true,
  showFloorLegend = true,
  routeStartLabel = "Start",
}) => {
  const { width: viewportWidth } = useWindowDimensions();
  const defaultFloorId = floors[0]?.id || "ground";
  const maxMapScale = viewportWidth < 480 && !fullscreen ? 2.2 : 3;
  const minMapScale = fullscreen ? 1 : 0.5;
  const safeInitialScale = Math.max(minMapScale, Math.min(Number(initialScale) || 1, maxMapScale));
  const [mapScale, setMapScale] = useState(safeInitialScale);
  const [activeFloor, setActiveFloor] = useState(selectedFloor || defaultFloorId);
  const [imageError, setImageError] = useState(false);
  const [focusedRoom, setFocusedRoom] = useState(null);
  const [hoveredVisitorGroupKey, setHoveredVisitorGroupKey] = useState(null);
  const [showWheelHint, setShowWheelHint] = useState(false);

  const scaleAnim = useRef(new Animated.Value(safeInitialScale)).current;
  const panAnim = useRef(new Animated.ValueXY()).current;
  const floorFadeAnim = useRef(new Animated.Value(1)).current;
  const routePulseAnim = useRef(new Animated.Value(0)).current;
  const mapScaleRef = useRef(safeInitialScale);
  const mapPanRef = useRef({ x: 0, y: 0 });
  const gestureStartPanRef = useRef({ x: 0, y: 0 });
  const mapSizeRef = useRef({ width: 0, height: 500 });
  const hasMountedRef = useRef(false);
  const zoomDelta = useMemo(() => Animated.subtract(scaleAnim, 1), [scaleAnim]);
  const canvasRef = useRef(null);
  const canvasOriginRef = useRef({ x: 0, y: 0 });
  const pinchRef = useRef(null);
  const cameraAnimationRef = useRef(null);
  const cameraTargetRef = useRef(safeInitialScale);
  const stopCameraAnimation = () => {
    const animation = cameraAnimationRef.current;
    cameraAnimationRef.current = null;
    animation?.stop();
  };
  const [stageSize, setStageSize] = useState(null);
  const [canvasSize, setCanvasSize] = useState(null);
  const stageSizeRef = useRef(null);
  const [selectedVisitorGroupKey, setSelectedVisitorGroupKey] = useState(null);
  const rememberStageSize = ({ nativeEvent: { layout: { width, height } } }) => {
    stageSizeRef.current = { width, height };
    setCamera(mapScaleRef.current, mapPanRef.current);
    setStageSize((previous) => previous?.width === width && previous?.height === height ? previous : { width, height });
  };

  const clampPan = (pan, scale = mapScaleRef.current) => {
    const mapWidth = mapSizeRef.current.width || viewportWidth || 320;
    const mapHeight = mapSizeRef.current.height || 500;
    const artworkWidth = stageSizeRef.current?.width || mapWidth;
    const artworkHeight = stageSizeRef.current?.height || mapHeight;
    const limitX = Math.max(0, (artworkWidth * scale - mapWidth) / 2);
    const limitY = Math.max(0, (artworkHeight * scale - mapHeight) / 2);

    return {
      x: Math.max(-limitX, Math.min(limitX, pan.x)),
      y: Math.max(-limitY, Math.min(limitY, pan.y)),
    };
  };

  const clampScale = (scale) => Math.max(minMapScale, Math.min(maxMapScale, scale));

  const setCamera = (scale, pan) => {
    mapScaleRef.current = scale;
    mapPanRef.current = clampPan(pan, scale);
    scaleAnim.setValue(scale);
    panAnim.setValue(mapPanRef.current);
    // Lay out labels against the smaller scale until each zoom step is reached.
    setMapScale(Math.floor(scale * 40 + 1e-6) / 40);
  };

  const zoomAround = (scale, anchor, startScale = mapScaleRef.current, startPan = mapPanRef.current, origin = anchor) =>
    getAnchoredMapPan(startScale, scale, startPan, origin, anchor);

  const getPinch = (touches = []) => {
    if (touches.length < 2) return null;
    const [first, second] = touches;
    const { width, height } = mapSizeRef.current;
    return {
      distance: Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY),
      center: {
        x: (first.pageX + second.pageX) / 2 - canvasOriginRef.current.x - width / 2,
        y: (first.pageY + second.pageY) / 2 - canvasOriginRef.current.y - height / 2,
      },
    };
  };

  const panResponder = useMemo(() => {
    const shouldMove = (event, { dx, dy }) =>
      event.nativeEvent.touches?.length >= 2 ||
      ((fullscreen || mapScaleRef.current > 1) && Math.hypot(dx, dy) > 4);
    const finish = () => {
      pinchRef.current = null;
      setMapScale(mapScaleRef.current);
    };
    let dragOffset = { x: 0, y: 0 };

    return PanResponder.create({
      onStartShouldSetPanResponderCapture: (event) => event.nativeEvent.touches?.length >= 2,
      onMoveShouldSetPanResponderCapture: shouldMove,
      onPanResponderGrant: (event) => {
        stopCameraAnimation();
        const touches = event.nativeEvent.touches?.map(({ pageX, pageY }) => ({ pageX, pageY }));
        const rememberPinch = () => {
          const pinch = getPinch(touches);
          if (pinch?.distance && !pinchRef.current) {
            pinchRef.current = { ...pinch, scale: mapScaleRef.current, pan: mapPanRef.current };
          }
        };
        gestureStartPanRef.current = mapPanRef.current;
        pinchRef.current = null;
        dragOffset = { x: 0, y: 0 };
        const canvas = canvasRef.current;
        if (Platform.OS === "web" && canvas?.getBoundingClientRect) {
          const bounds = canvas.getBoundingClientRect();
          canvasOriginRef.current = { x: bounds.left + window.scrollX, y: bounds.top + window.scrollY };
          rememberPinch();
        } else {
          canvas?.measure?.((x, y, width, height, pageX, pageY) => {
            canvasOriginRef.current = { x: pageX, y: pageY };
          });
          rememberPinch();
        }
      },
      onPanResponderMove: (event, { dx, dy }) => {
        const pinch = getPinch(event.nativeEvent.touches);
        if (pinch?.distance) {
          if (!pinchRef.current) {
            pinchRef.current = { ...pinch, scale: mapScaleRef.current, pan: mapPanRef.current };
          }
          const start = pinchRef.current;
          const scale = clampScale(start.scale * pinch.distance / start.distance);
          setCamera(scale, zoomAround(scale, pinch.center, start.scale, start.pan, start.center));
          return;
        }

        if (pinchRef.current) {
          pinchRef.current = null;
          gestureStartPanRef.current = mapPanRef.current;
          dragOffset = { x: dx, y: dy };
        }
        setCamera(mapScaleRef.current, {
          x: gestureStartPanRef.current.x + dx - dragOffset.x,
          y: gestureStartPanRef.current.y + dy - dragOffset.y,
        });
      },
      onPanResponderRelease: finish,
      onPanResponderTerminate: finish,
      onPanResponderTerminationRequest: () => !fullscreen && !pinchRef.current,
      onShouldBlockNativeResponder: () => fullscreen,
    });
  }, [activeFloor, fullscreen, maxMapScale, viewportWidth]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const canvas = canvasRef.current;
    if (!canvas?.addEventListener) return;
    let settle;
    let hintTimer;
    const onWheel = (event) => {
      const bounds = canvas.getBoundingClientRect();
      const factor = getWheelZoomFactor(event, { fullscreen, pageHeight: bounds.height });
      if (factor == null) {
        // Let the page scroll, and say how to zoom instead.
        if (event.deltaY) {
          setShowWheelHint(true);
          clearTimeout(hintTimer);
          hintTimer = setTimeout(() => setShowWheelHint(false), 1600);
        }
        return;
      }
      event.preventDefault();
      setShowWheelHint(false);
      stopCameraAnimation();
      const anchor = {
        x: event.clientX - bounds.left - bounds.width / 2,
        y: event.clientY - bounds.top - bounds.height / 2,
      };
      const scale = clampScale(mapScaleRef.current * factor);
      setCamera(scale, zoomAround(scale, anchor));
      clearTimeout(settle);
      settle = setTimeout(() => setMapScale(mapScaleRef.current), 100);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearTimeout(settle);
      clearTimeout(hintTimer);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [activeFloor, fullscreen, maxMapScale, viewportWidth]);

  const normalizeFloorId = (floorId) => {
    if (floorId === "mezzanine") {
      return "first";
    }
    return floorId;
  };

  const getDisplayFloorName = (floorId) => {
    const normalizedFloorId = normalizeFloorId(floorId);
    const matchingFloor = floors.find((floor) => normalizeFloorId(floor.id) === normalizedFloorId);

    if (matchingFloor?.name) {
      return matchingFloor.name;
    }

    return `${normalizedFloorId.charAt(0).toUpperCase()}${normalizedFloorId.slice(1)} Floor`;
  };

  // Update active floor when selected floor changes
  useEffect(() => {
    const nextFloor = selectedFloor || defaultFloorId;
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      setActiveFloor(nextFloor);
      setImageError(false);
      resetMapView();
      return;
    }
    if (nextFloor === activeFloor) return;

    Animated.timing(floorFadeAnim, {
      toValue: 0,
      duration: 120,
      useNativeDriver: Platform.OS !== "web",
    }).start(({ finished }) => {
      if (!finished) return;
      setActiveFloor(nextFloor);
      setImageError(false);
      resetMapView();
      Animated.timing(floorFadeAnim, {
        toValue: 1,
        duration: 260,
        useNativeDriver: Platform.OS !== "web",
      }).start();
    });
  }, [defaultFloorId, selectedFloor]);

  const resetMapView = () => {
    stopCameraAnimation();
    setSelectedVisitorGroupKey(null);
    setFocusedRoom(null);
    mapScaleRef.current = safeInitialScale;
    mapPanRef.current = { x: 0, y: 0 };
    setMapScale(safeInitialScale);
    scaleAnim.setValue(safeInitialScale);
    panAnim.setValue({ x: 0, y: 0 });
  };

  const handleFloorSelect = (floorId) => {
    if (!floorId || floorId === activeFloor) return;
    Animated.timing(floorFadeAnim, {
      toValue: 0,
      duration: 120,
      useNativeDriver: Platform.OS !== "web",
    }).start(({ finished }) => {
      if (!finished) return;
      setActiveFloor(floorId);
      setImageError(false);
      resetMapView();
      onFloorChange?.(floorId);
      Animated.timing(floorFadeAnim, {
        toValue: 1,
        duration: 260,
        useNativeDriver: Platform.OS !== "web",
      }).start();
    });
  };

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(routePulseAnim, {
          toValue: 1,
          duration: 1200,
          useNativeDriver: false,
        }),
        Animated.timing(routePulseAnim, {
          toValue: 0,
          duration: 1200,
          useNativeDriver: false,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [routePulseAnim]);

  // Get floor plan image based on selected floor from blueprints
  const getFloorPlanImage = () => {
    if (!mapBlueprints) {
      return null;
    }

    if (mapBlueprints[activeFloor]) {
      return mapBlueprints[activeFloor];
    }

    const normalizedFloorId = normalizeFloorId(activeFloor);
    const aliasFloorId = normalizedFloorId === "first" ? "mezzanine" : normalizedFloorId;

    if (mapBlueprints[normalizedFloorId]) {
      return mapBlueprints[normalizedFloorId];
    }

    if (mapBlueprints[aliasFloorId]) {
      return mapBlueprints[aliasFloorId];
    }

    return null;
  };

  // Get office position from blueprint data
  const getOfficePosition = (officeId) => {
    if (officePositions && officePositions[officeId]) {
      const pos = officePositions[officeId];
      return { x: `${pos.x}%`, y: `${pos.y}%` };
    }
    // Return null if no position data available - office won't be rendered
    return null;
  };

  const getFloorLabels = () => {
    const normalizedActiveFloor = normalizeFloorId(activeFloor);
    return (
      mapLabels?.[activeFloor] ||
      mapLabels?.[normalizedActiveFloor] ||
      (normalizedActiveFloor === "first" ? mapLabels?.mezzanine : null) ||
      []
    );
  };

  const getVisitorCoordinates = (visitor) => getMapCoordinates(visitor?.location?.coordinates);

  // Only the artwork scales. Overlay anchors translate from the same stage center.
  const projectAnchor = (x, y, offsetX = 0, offsetY = 0) => {
    const point = { x: Number.parseFloat(x), y: Number.parseFloat(y) };
    const offset = getMapZoomOffset(point, stageSize || mapSizeRef.current);
    return {
      left: `${point.x}%`,
      top: `${point.y}%`,
      marginLeft: offsetX,
      marginTop: offsetY,
      transform: [
        { translateX: Animated.multiply(zoomDelta, offset.x) },
        { translateY: Animated.multiply(zoomDelta, offset.y) },
      ],
    };
  };

  // Get visitor status color
  const getVisitorStatusColor = (status) => {
    switch(status) {
      case "active":
      case "checked_in":
        return "#10B981";
      case "moving":
        return "#F59E0B";
      case "alert":
        return "#DC2626";
      default:
        return "#6B7280";
    }
  };

  const getVisitorMovementAction = (visitor = {}) =>
    String(
      visitor?.location?.action ||
        visitor?.currentLocation?.action ||
        visitor?.sourceVisitor?.currentLocation?.action ||
        "",
    ).toLowerCase();

  const getVisitorMarkerColor = (visitor) => {
    if (visitor?.markerColor) return visitor.markerColor;
    if (visitor?.mapState === "attention" || visitor?.needsAttention) return statusColors.danger.ink;
    if (visitor?.wrongLocationAlerts?.length) return statusColors.danger.ink;
    const action = getVisitorMovementAction(visitor);
    if (action === "office_departure") return statusColors.warning.ink;
    if (action === "location_update") return designColors.runway;
    if (visitor.status === "checked_in" || visitor.status === "active") {
      return statusColors.success.ink;
    }
    return getVisitorStatusColor(visitor.status);
  };

  const getVisitorInitials = (visitor = {}) => {
    const name = String(visitor?.name || visitor?.fullName || visitor?.email || "V").trim();
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.slice(0, 2).toUpperCase();
  };

  const getVisitorLastSeenAt = (visitor) =>
    visitor?.lastUpdate ||
    visitor?.location?.timestamp ||
    visitor?.location?.lastSeenAt ||
    visitor?.sourceVisitor?.currentLocation?.lastSeenAt ||
    visitor?.sourceVisitor?.updatedAt;

  const formatFreshnessLabel = (dateValue) => {
    const timestamp = new Date(dateValue).getTime();
    if (!Number.isFinite(timestamp)) {
      return { label: "No recent update", state: TRACKING_FRESHNESS.STALE, color: "#64748B" };
    }

    const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (diffSeconds < 45) {
      return { label: "Live now", state: TRACKING_FRESHNESS.LIVE, color: "#10B981" };
    }
    if (diffSeconds < 180) {
      return { label: `${Math.max(1, Math.floor(diffSeconds / 60))}m ago`, state: TRACKING_FRESHNESS.RECENT, color: designColors.runway };
    }
    if (diffSeconds < 900) {
      return { label: `${Math.floor(diffSeconds / 60)}m ago`, state: TRACKING_FRESHNESS.AGING, color: "#F59E0B" };
    }

    return { label: "Stale", state: TRACKING_FRESHNESS.STALE, color: "#64748B" };
  };

  const getVisitorFreshness = (visitor) => formatFreshnessLabel(getVisitorLastSeenAt(visitor));

  const getTrackingSourceLabel = (visitor) => {
    const source = String(
      visitor?.trackingSource ||
        visitor?.location?.source ||
        visitor?.sourceVisitor?.currentLocation?.source ||
        "",
    ).toLowerCase();

    if (source.includes("phone")) return "Phone checkpoint";
    if (source.includes("arduino") || source.includes("tap") || source.includes("nfc")) return "Tap checkpoint";
    if (source.includes("manual")) return "Manual";
    if (source.includes("estimate")) return "Estimated";
    return "Tracking";
  };

  const getVisibleVisitors = () => {
    if (!visitors || visitors.length === 0) return [];

    const normalizedActiveFloor = normalizeFloorId(activeFloor);
    return visitors.filter((visitor) => {
      const visitorFloor = normalizeFloorId(visitor?.location?.floor);
      return Boolean(getMapCoordinates(visitor?.location?.coordinates)) && (!visitorFloor || visitorFloor === normalizedActiveFloor);
    });
  };

  const getVisitorGroupKey = (visitor) => {
    const floor = normalizeFloorId(visitor?.location?.floor || activeFloor);
    const { x, y } = getVisitorCoordinates(visitor);
    return `${floor}:${Math.round(x * 2) / 2}:${Math.round(y * 2) / 2}`;
  };

  const groupVisibleVisitors = (visibleVisitors) => {
    const groups = new Map();
    visibleVisitors.forEach((visitor) => {
      const key = getVisitorGroupKey(visitor);
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key).push(visitor);
    });

    return Array.from(groups.entries()).map(([key, groupVisitors]) => ({
      key,
      visitors: groupVisitors,
      primaryVisitor: groupVisitors[0],
    }));
  };

  const renderMapEmptyState = (visibleVisitors) => {
    if (visibleVisitors.length > 0) return null;
    return (
      <View style={styles.mapEmptyState} pointerEvents="none">
        <View style={styles.mapEmptyStateCard}>
          <View style={styles.mapEmptyStateIcon}>
            <Ionicons name="location-outline" size={18} color={designColors.runway} />
          </View>
          <View style={styles.mapEmptyStateCopy}>
            <Text style={styles.mapEmptyStateTitle}>No visitors on this floor</Text>
            <Text style={styles.mapEmptyStateText}>
              A visitor appears here after a recorded checkpoint tap.
            </Text>
          </View>
        </View>
      </View>
    );
  };

  // Render floor navigation
  const renderFloorNavigation = () => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.floorNavigationScroll}>
      <View style={styles.floorNavigation}>
        {floors.map((floor) => (
          <MapPressable
            key={floor.id}
            style={[
              styles.floorButton,
              activeFloor === floor.id && styles.floorButtonActive,
            ]}
            onPress={() => handleFloorSelect(floor.id)}
            accessibilityLabel={`Show ${floor.name} map`}
            accessibilityState={{ selected: activeFloor === floor.id }}
          >
            <Ionicons 
              name={floor.icon} 
              size={16} 
              color={activeFloor === floor.id ? "#FFFFFF" : "#6B7280"} 
            />
            <Text
              style={[
                styles.floorButtonText,
                activeFloor === floor.id && styles.floorButtonTextActive,
              ]}
            >
              {floor.name}
            </Text>
          </MapPressable>
        ))}
      </View>
    </ScrollView>
  );

  // Render office labels - only if we have actual office positions
  const renderOfficeLabels = () => {
    // Don't render if no office positions provided
    if (!officePositions || Object.keys(officePositions).length === 0) {
      return null;
    }
    
    let displayOffices = offices.filter(o => o.id !== "all");
    
    const normalizedActiveFloor = normalizeFloorId(activeFloor);
    displayOffices = displayOffices.filter(
      (office) => normalizeFloorId(office.floor) === normalizedActiveFloor
    );
    
    // Filter by selected office
    if (selectedOffice !== "all") {
      displayOffices = displayOffices.filter(o => o.name === selectedOffice);
    }
    
    return displayOffices.map((office) => {
      const position = getOfficePosition(office.id);
      if (!position) return null;
      
      return (
        <Animated.View
          key={office.id}
          style={{
            position: "absolute", zIndex: 5,
            ...projectAnchor(position.x, position.y),
          }}
        >
          <MapPressable
            style={[styles.officeLabel, { position: "relative" }]}
            onPress={() => onVisitorSelect?.({ office: office.name })}
            accessibilityLabel={`Office ${office.name}`}
          >
            <View style={styles.officeLabelContent}>
              <Ionicons name={office.icon} size={12} color={designColors.surface} />
              <Text style={styles.officeLabelText} numberOfLines={1} ellipsizeMode="tail">
                {getCompactOfficeLabel(office.name)}
              </Text>
            </View>
          </MapPressable>
        </Animated.View>
      );
    });
  };

  const renderMapLabels = () => {
    if (mapScale < 1.4) return null;
    const labels = getFloorLabels().map((label) =>
      label === focusedRoom ? { ...label, emphasis: true } : label,
    );
    if (!labels.length) return null;

    if (!stageSize?.width || !stageSize?.height) return null;
    const markerCoordinates = showVisitorMarkers
      ? visitorGroups.map(({ primaryVisitor }) => primaryVisitor.location.coordinates)
      : [];
    const floor = normalizeFloorId(activeFloor);
    for (const marker of destinationMarkers) {
      if (normalizeFloorId(marker.floor) !== floor) continue;
      const position = marker.position || getOfficePosition(marker.officeId);
      if (position) markerCoordinates.push({
        x: Number.parseFloat(position.x),
        y: Number.parseFloat(position.y),
      });
    }
    return layoutCheckpointLabels(labels, { ...stageSize, zoom: mapScale, markerCoordinates }).map(
      ({ label, text, labelWidth, labelHeight, lineCount, fontSize, lineHeight, offsetX, offsetY }) => (
        <Animated.View
          key={label.id || `${text}-${label.x}-${label.y}`}
          pointerEvents="none"
          style={[
            styles.mapTextLabel,
            label.emphasis && styles.mapTextLabelEmphasis,
            {
              ...projectAnchor(label.x, label.y, offsetX, offsetY),
              width: labelWidth,
              minHeight: labelHeight,
            },
          ]}
        >
          <Text
            style={[styles.mapTextLabelText, { fontSize, lineHeight }]}
            allowFontScaling={false}
            numberOfLines={lineCount}
          >
            {text}
          </Text>
        </Animated.View>
      ),
    );
  };

  const renderDefaultHoverCard = (groupVisitors) => (
    <View style={[styles.hoverCard, groupVisitors.length > 1 && styles.hoverCardWide]}>
      <Text style={styles.hoverCardGroupTitle}>
        {groupVisitors.length > 1 ? `${groupVisitors.length} visitors here` : "Visitor details"}
      </Text>
      <View style={styles.hoverVisitorGrid}>
        {groupVisitors.map((visitor) => {
          const freshness = getVisitorFreshness(visitor);
          return (
            <TouchableOpacity
              key={visitor.id}
              style={styles.hoverVisitorTile}
              onPress={() => { setSelectedVisitorGroupKey(null); onVisitorSelect?.(visitor); }}
              accessibilityRole="button"
              accessibilityLabel={`Open ${visitor.name || "visitor"} details`}
            >
              <Text style={styles.hoverCardName} numberOfLines={1}>{visitor.name}</Text>
              <Text style={styles.hoverCardPurpose} numberOfLines={1}>{visitor.purpose || "On-site visitor"}</Text>
              <View style={styles.hoverCardDetails}>
                <View style={styles.hoverCardDetail}>
                  <Ionicons name="time-outline" size={13} color="#6B7280" />
                  <Text style={styles.hoverCardDetailText} numberOfLines={1}>{freshness.label}</Text>
                </View>
                <View style={styles.hoverCardDetail}>
                  <Ionicons name="navigate-outline" size={13} color="#6B7280" />
                  <Text style={styles.hoverCardDetailText} numberOfLines={1}>{getTrackingSourceLabel(visitor)}</Text>
                </View>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  // Render visitor markers
  const renderVisitorMarkers = () => {
    if (!showVisitorMarkers) return null;

    return visitorGroups.map(({ key, visitors: groupVisitors, primaryVisitor }) => {
      const visitor = primaryVisitor;
      const statusColor = getVisitorMarkerColor(visitor);
      const { x, y } = getVisitorCoordinates(visitor);
      const isHovered =
        hoveredVisitorGroupKey === key ||
        groupVisitors.some((groupVisitor) => hoveredVisitor?.id === groupVisitor.id);
      
      return (
        <Animated.View
          key={key}
          style={[styles.visitorMarker, projectAnchor(x, y, -12, -12)]}
          onMouseEnter={() => {
            setHoveredVisitorGroupKey(key);
            onVisitorHover?.(visitor);
          }}
          onMouseLeave={() => {
            setHoveredVisitorGroupKey(null);
            onVisitorLeave?.();
          }}
        >
          <TouchableOpacity
            style={[
              styles.visitorMarkerDot, 
              groupVisitors.length > 1 && styles.visitorMarkerDotCluster,
              visitor.isSelfMarker && styles.visitorMarkerDotSelf,
              { backgroundColor: statusColor }
            ]}
            onPress={() => {
              if (groupVisitors.length === 1) onVisitorSelect?.(visitor);
              else setSelectedVisitorGroupKey((previous) => previous === key ? null : key);
            }}
            accessibilityRole="button"
            accessibilityLabel={
              groupVisitors.length > 1
                ? `${groupVisitors.length} visitors at this map marker`
                : `Open ${visitor.name || "visitor"} map marker`
            }
          >
            <View style={[styles.visitorMarkerPulse, { backgroundColor: statusColor + "40" }]} />
            <Text style={styles.visitorMarkerCountText}>
              {groupVisitors.length > 1 ? groupVisitors.length : getVisitorInitials(visitor)}
            </Text>
          </TouchableOpacity>
          {visitor.isSelfMarker ? (
            <View style={styles.visitorMarkerSelfLabel}>
              <Text style={styles.visitorMarkerSelfLabelText} numberOfLines={1}>
                You
              </Text>
            </View>
          ) : null}
          {isHovered && groupVisitors.length === 1 && (renderHoverCard?.(groupVisitors, visitor) || renderDefaultHoverCard(groupVisitors))}
        </Animated.View>
      );
    });
  };

  const renderDestinationMarkers = () => {
    const normalizedActiveFloor = normalizeFloorId(activeFloor);
    const visibleDestinations = destinationMarkers.filter(
      (marker) => normalizeFloorId(marker.floor) === normalizedActiveFloor
    );

    if (!visibleDestinations.length) return null;

    return visibleDestinations.map((marker) => {
      const position = marker.position || getOfficePosition(marker.officeId);
      if (!position) return null;
      return (
        <Animated.View
          key={marker.id || marker.officeId || marker.label}
          style={[styles.destinationMarker, projectAnchor(position.x, position.y, -13, -13)]}
        >
          <Animated.View
            style={[
              styles.destinationMarkerPulse,
              {
                opacity: routePulseAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.45, 0.1],
                }),
                transform: [
                  {
                    scale: routePulseAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, 1.55],
                    }),
                  },
                ],
              },
            ]}
          />
          <View style={styles.destinationMarkerPin}>
            <Ionicons name={marker.icon || "navigate"} size={13} color={designColors.surface} />
          </View>
          <View style={styles.destinationMarkerLabel}>
            <Text style={styles.destinationMarkerLabelText} numberOfLines={1}>
              {marker.label || "Go here"}
            </Text>
          </View>
        </Animated.View>
      );
    });
  };

  const renderRouteGuide = () => {
    const normalizedActiveFloor = normalizeFloorId(activeFloor);
    const marker = destinationMarkers.find(
      (item) => normalizeFloorId(item.floor) === normalizedActiveFloor,
    );
    if (!marker) return null;

    const position = marker.position || getOfficePosition(marker.officeId);
    if (!position) return null;

    const activeSelfMarker = visibleVisitors.find(
      (visitor) =>
        visitor?.isSelfMarker &&
        normalizeFloorId(visitor?.location?.floor || activeFloor) === normalizedActiveFloor,
    );
    const selfCoordinates = activeSelfMarker ? getVisitorCoordinates(activeSelfMarker) : null;
    const fallbackStartPosition =
      officePositions?.["ground-lobby"] ||
      officePositions?.["main-gate"] ||
      { x: 6.8, y: 40 };
    const start =
      selfCoordinates &&
      Number.isFinite(Number(selfCoordinates.x)) &&
      Number.isFinite(Number(selfCoordinates.y))
        ? { x: Number(selfCoordinates.x), y: Number(selfCoordinates.y) }
        : normalizedActiveFloor === "ground"
          ? fallbackStartPosition
          : { x: 84, y: 70 };
    const end = {
      x: typeof position.x === "number" ? position.x : Number.parseFloat(position.x),
      y: typeof position.y === "number" ? position.y : Number.parseFloat(position.y),
    };
    if (!Number.isFinite(end.x) || !Number.isFinite(end.y)) return null;
    if (selfCoordinates && Math.hypot(end.x - start.x, end.y - start.y) < 0.5) return null;

    const isLobbyToRegistrar =
      floorPlanImage === MONITORING_MAP_BLUEPRINTS.ground &&
      marker.officeId === "ground-registrar" &&
      Math.abs(start.x - 6.8) < 2 && Math.abs(start.y - 40) < 3 &&
      Math.abs(end.x - 26.9) < 2 && Math.abs(end.y - 46.8) < 3;
    // The ground-floor drawing shows the Registrar door on the east side of the room.
    const points = isLobbyToRegistrar
      ? [start, { x: start.x, y: 36 }, { x: 28.6, y: 36 }, { x: 28.6, y: end.y }, end]
      : [start, { x: end.x, y: start.y }, end];
    const arrow = isLobbyToRegistrar ? { x: 20, y: 36 } : { x: (start.x + end.x) / 2, y: start.y };

    return (
      <View style={[styles.routeGuideLayer, { pointerEvents: "none" }]}>
        {points.slice(1).map((point, index) => {
          const previous = points[index];
          const vertical = previous.x === point.x;
          const length = vertical ? Math.abs(point.y - previous.y) : Math.abs(point.x - previous.x);
          if (length === 0) return null;
          const anchor = projectAnchor(Math.min(point.x, previous.x), Math.min(point.y, previous.y));
          return (
            <Animated.View
              key={index}
              style={[
                styles.routeGuideSegment,
                vertical && styles.routeGuideSegmentVertical,
                {
                  ...anchor,
                  [vertical ? "height" : "width"]: `${length}%`,
                  transformOrigin: "left top",
                  transform: [...anchor.transform, vertical ? { scaleY: scaleAnim } : { scaleX: scaleAnim }],
                  opacity: routePulseAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.42, 0.82],
                  }),
                },
              ]}
            />
          );
        })}
        <Animated.View
          style={[
            styles.routeStartMarker,
            {
              ...projectAnchor(arrow.x, arrow.y, -10, -10),
              backgroundColor: "rgba(10, 61, 145, 0.85)",
            },
          ]}
        >
          <Ionicons name="arrow-forward" size={10} color={designColors.surface} />
        </Animated.View>
        <Animated.View
          style={[
            styles.routeStartMarker,
            {
              ...projectAnchor(start.x, start.y, -18, -18),
            },
          ]}
        >
          <Text style={styles.routeStartMarkerText}>{routeStartLabel}</Text>
        </Animated.View>
      </View>
    );
  };

  const animateCamera = (scale, pan) => {
    stopCameraAnimation();
    cameraTargetRef.current = scale;
    const fromScale = mapScaleRef.current;
    const fromPan = mapPanRef.current;
    const targetPan = clampPan(pan, scale);
    const progress = new Animated.Value(0);
    const subscription = progress.addListener(({ value }) => {
      setCamera(fromScale + (scale - fromScale) * value, {
        x: fromPan.x + (targetPan.x - fromPan.x) * value,
        y: fromPan.y + (targetPan.y - fromPan.y) * value,
      });
    });
    const animation = Animated.timing(progress, { toValue: 1, duration: 180, useNativeDriver: false });
    cameraAnimationRef.current = animation;
    animation.start(({ finished }) => {
      progress.removeListener(subscription);
      if (cameraAnimationRef.current !== animation) return;
      cameraAnimationRef.current = null;
      if (finished) setCamera(scale, targetPan);
      setMapScale(mapScaleRef.current);
    });
  };

  useEffect(() => stopCameraAnimation, []);

  const stepZoom = (step) => {
    const scale = clampScale((cameraAnimationRef.current ? cameraTargetRef.current : mapScaleRef.current) + step);
    animateCamera(scale, zoomAround(scale, { x: 0, y: 0 }));
  };

  const handleReset = () => {
    setSelectedVisitorGroupKey(null);
    setFocusedRoom(null);
    animateCamera(safeInitialScale, { x: 0, y: 0 });
  };

  const handleCenterDestination = () => {
    const normalizedActiveFloor = normalizeFloorId(activeFloor);
    const marker = destinationMarkers.find(
      (item) => normalizeFloorId(item.floor) === normalizedActiveFloor,
    );
    if (!marker) {
      handleReset();
      return;
    }
    const position = marker.position || getOfficePosition(marker.officeId);
    if (!position) {
      handleReset();
      return;
    }
    const targetScale = Math.min(maxMapScale, 1.8);
    const offset = getMapZoomOffset({
      x: Number.parseFloat(position.x),
      y: Number.parseFloat(position.y),
    }, stageSize || mapSizeRef.current);
    animateCamera(targetScale, { x: -offset.x * targetScale, y: -offset.y * targetScale });
  };

  const focusRoom = (room) => {
    const point = { x: Number.parseFloat(room.x), y: Number.parseFloat(room.y) };
    if (!getMapCoordinates(point)) return;
    setFocusedRoom(room);
    const targetScale = Math.min(maxMapScale, Math.max(1.7, mapScaleRef.current));
    const offset = getMapZoomOffset(point, stageSize || mapSizeRef.current);
    animateCamera(targetScale, { x: -offset.x * targetScale, y: -offset.y * targetScale });
  };

  const floorPlanImage = getFloorPlanImage();
  const isDiagramBlueprint =
    floorPlanImage &&
    typeof floorPlanImage === "object" &&
    floorPlanImage.type === "diagram";
  const hasBlueprint = floorPlanImage !== null && !isDiagramBlueprint && !imageError;
  const shouldShowOfficeLabels = !hasBlueprint;
  const floorNames = hasBlueprint ? getFloorLabels() : [];
  const shouldShowMapLabels = floorNames.length > 0;
  const visibleVisitors = useMemo(getVisibleVisitors, [visitors, activeFloor]);
  const visitorGroups = useMemo(() => groupVisibleVisitors(visibleVisitors), [visibleVisitors, activeFloor]);
  const selectedVisitorGroup = visitorGroups.find(({ key }) => key === selectedVisitorGroupKey);
  const normalizedActiveFloor = normalizeFloorId(activeFloor);
  const blueprintAspectRatio =
    FLOOR_BLUEPRINT_ASPECT_RATIOS[activeFloor] ||
    FLOOR_BLUEPRINT_ASPECT_RATIOS[normalizedActiveFloor] ||
    (normalizedActiveFloor === "first"
      ? FLOOR_BLUEPRINT_ASPECT_RATIOS.mezzanine
      : null) ||
    940 / 280;
  const compactCanvas = !fullscreen && hasBlueprint
    ? { height: Math.max(230, (canvasSize?.width || viewportWidth) / blueprintAspectRatio + 112), minHeight: 0 }
    : null;

  return (
    <View style={[styles.mapContainer, darkMap && styles.darkMapSurface, fullscreen && styles.mapContainerFullscreen]}>
      {showFloorNavigation ? renderFloorNavigation() : null}
      
      <View
        ref={canvasRef}
        style={[styles.mapCanvas, darkMap && styles.darkMapCanvas, fullscreen && styles.mapCanvasFullscreen, compactCanvas]}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          mapSizeRef.current = { width, height };
          setCanvasSize((previous) => previous?.width === width && previous?.height === height ? previous : { width, height });
          setCamera(mapScaleRef.current, mapPanRef.current);
          canvasRef.current?.measure?.((x, y, width, height, pageX, pageY) => {
            canvasOriginRef.current = { x: pageX, y: pageY };
          });
        }}
      >
        <Animated.View
          {...panResponder.panHandlers}
          style={[
            styles.mapZoomLayer,
            (fullscreen || hasBlueprint) && styles.mapZoomLayerFullscreen,
            {
              opacity: floorFadeAnim,
              transform: [
                { translateX: panAnim.x },
                { translateY: panAnim.y },
              ],
            },
          ]}
        >
          {/* Floor Plan Image or Placeholder */}
          {hasBlueprint ? (
            <View
              onLayout={rememberStageSize}
              style={[
                styles.floorPlanStage,
                {
                  aspectRatio: blueprintAspectRatio,
                  width: canvasSize
                    ? Math.min(canvasSize.width, canvasSize.height * blueprintAspectRatio)
                    : "100%",
                },
              ]}
            >
              <Animated.View pointerEvents="none" style={[styles.floorPlanImage, { transform: [{ scale: scaleAnim }] }]}>
                <Image
                  source={floorPlanImage}
                  style={styles.floorPlanImage}
                  resizeMode="stretch"
                  onError={() => setImageError(true)}
                />
                {floorPlanImage === MONITORING_MAP_BLUEPRINTS[normalizedActiveFloor] && (
                  <CampusFloorDetails floor={normalizedActiveFloor} />
                )}
                {floorPlanImage === MONITORING_MAP_BLUEPRINTS.ground && (
                  <View style={styles.groundStairTreads} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    {Array.from({ length: 10 }, (_, step) => (
                      <View key={step} style={styles.groundStairTread} />
                    ))}
                  </View>
                )}
              </Animated.View>

              {/* Text labels, visitors, and destinations share the blueprint coordinate space. */}
              {shouldShowMapLabels ? renderMapLabels() : null}
              {renderRouteGuide()}
              {renderVisitorMarkers()}
              {renderDestinationMarkers()}
            </View>
          ) : (
            <View onLayout={rememberStageSize} style={styles.fallbackMapStage}>
              <View style={styles.floorPlanPlaceholder}>
                <View style={styles.floorPlanContent}>
                  <Ionicons
                    name="map-outline"
                    size={64}
                    color="#9CA3AF"
                  />
                  <Text style={styles.floorPlanTitle}>
                    {getDisplayFloorName(activeFloor)}
                  </Text>
                  <Text style={styles.floorPlanSubtitle}>
                    {!mapBlueprints
                      ? "Upload map blueprints to start tracking"
                      : "Floor blueprint not uploaded yet."}
                  </Text>
                  <View style={styles.floorPlanFeatures}>
                    <View style={styles.featureItem}>
                      <Ionicons name="people-outline" size={14} color="#6B7280" />
                      <Text style={styles.featureText}>
                        {visitors.length} Active Visitors
                      </Text>
                    </View>
                    <View style={styles.featureItem}>
                      <Ionicons name="layers-outline" size={14} color="#6B7280" />
                      <Text style={styles.featureText}>
                        {floors.length} Floors
                      </Text>
                    </View>
                  </View>
                </View>
              </View>

              {/* Office pills are still used only when there is no real blueprint image. */}
              {shouldShowOfficeLabels ? renderOfficeLabels() : null}
              {renderRouteGuide()}
              {renderVisitorMarkers()}
              {renderDestinationMarkers()}
            </View>
          )}
        </Animated.View>

        {renderMapEmptyState(visibleVisitors)}

        {/* Map Controls */}
        <View style={styles.mapControls}>
          <MapPressable
            style={[styles.mapControlButton, styles.mapControlButtonPrimary, mapScale >= maxMapScale && styles.mapControlButtonDisabled]}
            onPress={() => stepZoom(0.25)}
            accessibilityLabel="Zoom map in"
            disabled={mapScale >= maxMapScale}
            accessibilityState={{ disabled: mapScale >= maxMapScale }}
          >
            <Ionicons name="add" size={20} color={designColors.surface} />
          </MapPressable>
          <MapPressable
            style={[styles.mapControlButton, mapScale <= minMapScale && styles.mapControlButtonDisabled]}
            onPress={() => stepZoom(-0.25)}
            accessibilityLabel="Zoom map out"
            disabled={mapScale <= minMapScale}
            accessibilityState={{ disabled: mapScale <= minMapScale }}
          >
            <Ionicons name="remove" size={20} color={designColors.runway} />
          </MapPressable>
          <MapPressable
            style={styles.mapControlButton}
            onPress={handleCenterDestination}
            accessibilityLabel="Center on destination"
          >
            <Ionicons name="navigate-outline" size={19} color={designColors.runway} />
          </MapPressable>
          <MapPressable
            style={styles.mapControlButton}
            onPress={handleReset}
            accessibilityLabel="Reset map view"
          >
            <Ionicons name="scan-outline" size={19} color={designColors.runway} />
          </MapPressable>
        </View>
        
        {/* Active Visitors Count */}
        {showActiveVisitorsBadge ? (
          <View style={styles.activeVisitorsBadge}>
            <Ionicons name="people" size={16} color={designColors.surface} />
            <Text style={styles.activeVisitorsBadgeText}>
              {visibleVisitors.length} mapped
            </Text>
          </View>
        ) : null}

        <View style={styles.zoomLevelBadge}>
          <Text style={styles.zoomLevelText}>{Math.round(mapScale * 100)}%</Text>
        </View>

        {showWheelHint ? (
          <View style={styles.mapWheelHint} pointerEvents="none" accessibilityLiveRegion="polite">
            <Text style={styles.mapWheelHintText}>To zoom, pinch or hold Ctrl/⌘ while scrolling</Text>
          </View>
        ) : null}
      </View>
      
      {floorNames.length > 0 && (
        <View style={styles.roomDirectory}>
          <Text style={[styles.roomDirectoryTitle, darkMap && styles.darkMapText]}>Room names</Text>
          <ScrollView horizontal contentContainerStyle={styles.roomDirectoryList}>
            {floorNames.map((room, index) => (
              <MapPressable
                key={`${room.id || room.text}-${index}`}
                style={[styles.roomDirectoryButton, darkMap && styles.darkMapButton, room === focusedRoom && styles.roomDirectoryButtonSelected]}
                accessibilityState={{ selected: room === focusedRoom }}
                onPress={() => focusRoom(room)}
              >
                <Text style={[styles.roomDirectoryText, darkMap && styles.darkMapText]}>
                  {String(room.text || "").replace(/\s+/g, " ").trim()}
                </Text>
              </MapPressable>
            ))}
          </ScrollView>
        </View>
      )}

      {selectedVisitorGroup ? (
          <View style={[styles.floorLegend, darkMap && styles.darkMapButton]}>
            <Text style={[styles.floorLegendTitle, darkMap && styles.darkMapText]}>{selectedVisitorGroup.visitors.length} visitors at this checkpoint</Text>
            {selectedVisitorGroup.visitors.map((visitor) => (
              <MapPressable
                key={visitor.id}
                style={styles.floorButton}
                onPress={() => { setSelectedVisitorGroupKey(null); onVisitorSelect?.(visitor); }}
                accessibilityLabel={`Open ${visitor.name || "visitor"} details`}
              >
                <Text style={styles.floorButtonText}>{visitor.name || "Visitor"} · {getVisitorFreshness(visitor).label}</Text>
              </MapPressable>
            ))}
          </View>
      ) : null}

      {showVisitorMarkers ? (
        <View style={[styles.floorLegend, darkMap && styles.darkMapButton]}>
          <Text style={[styles.floorLegendTitle, darkMap && styles.darkMapText]}>Recorded checkpoint markers</Text>
          <View style={styles.floorLegendItems}>
            {[
              ["Checked in", statusColors.success.ink],
              ["Office tap recorded", designColors.runway],
              ["Office departure", statusColors.warning.ink],
              ["Needs attention", statusColors.danger.ink],
            ].map(([label, color]) => (
              <View key={label} style={styles.floorLegendItem}>
                <View style={[styles.floorLegendColor, { backgroundColor: color }]} />
                <Text style={[styles.floorLegendText, darkMap && styles.darkMapText]}>{label}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* Floor Guide */}
      {showFloorLegend && !fullscreen && <View style={[styles.floorLegend, darkMap && styles.darkMapButton]}>
        <Text style={[styles.floorLegendTitle, darkMap && styles.darkMapText]}>Floor Guide</Text>
        <View style={styles.floorLegendItems}>
          {floors.map((floor) => (
            <View key={floor.id} style={styles.floorLegendItem}>
              <View style={[
                styles.floorLegendColor, 
                { backgroundColor: 
                  floor.id === "ground" ? "#2563EB" :
                  floor.id === "first" || floor.id === "mezzanine" ? "#10B981" :
                  floor.id === "second" ? "#F59E0B" : "#7C3AED"
                }
              ]} />
              <Text style={[styles.floorLegendText, darkMap && styles.darkMapText]}>{floor.name}</Text>
            </View>
          ))}
        </View>
      </View>}
    </View>
  );
};

export default CampusMap;
