// App Store screenshot presets (editable in code)
const APP_STORE_PRESETS = [
  {
    id: 'iphone_67_portrait',
    label: 'iPhone 6.7" Portrait',
    width: 1290,
    height: 2796,
    deviceCategory: 'iPhone',
  },
  {
    id: 'iphone_67_landscape',
    label: 'iPhone 6.7" Landscape',
    width: 2796,
    height: 1290,
    deviceCategory: 'iPhone',
  },
  {
    id: 'iphone_65_portrait',
    label: 'iPhone 6.5" Portrait',
    width: 1242,
    height: 2688,
    deviceCategory: 'iPhone',
  },
  {
    id: 'iphone_65_landscape',
    label: 'iPhone 6.5" Landscape',
    width: 2688,
    height: 1242,
    deviceCategory: 'iPhone',
  },
  {
    id: 'iphone_55_portrait',
    label: 'iPhone 5.5" Portrait (Legacy)',
    width: 1242,
    height: 2208,
    deviceCategory: 'iPhone',
  },
  {
    id: 'iphone_55_landscape',
    label: 'iPhone 5.5" Landscape (Legacy)',
    width: 2208,
    height: 1242,
    deviceCategory: 'iPhone',
  },
  {
    id: 'ipad_129_portrait',
    label: 'iPad 12.9" Portrait',
    width: 2048,
    height: 2732,
    deviceCategory: 'iPad',
  },
  {
    id: 'ipad_129_landscape',
    label: 'iPad 12.9" Landscape',
    width: 2732,
    height: 2048,
    deviceCategory: 'iPad',
  },
  {
    id: 'ipad_11_portrait',
    label: 'iPad 11" Portrait',
    width: 1668,
    height: 2388,
    deviceCategory: 'iPad',
  },
  {
    id: 'ipad_11_landscape',
    label: 'iPad 11" Landscape',
    width: 2388,
    height: 1668,
    deviceCategory: 'iPad',
  },
];

figma.showUI(__html__, { width: 520, height: 780, themeColors: true });

sendSelectionUpdate();
figma.on('selectionchange', sendSelectionUpdate);

figma.ui.onmessage = async (message) => {
  try {
    if (!message || !message.type) {
      return;
    }

    if (message.type === 'REFRESH_SELECTION') {
      sendSelectionUpdate();
      return;
    }

    if (message.type === 'EXPORT_PNGS') {
      await handleExportRequest(message);
      return;
    }

    if (message.type === 'CLOSE_PLUGIN') {
      figma.closePlugin();
    }
  } catch (error) {
    figma.ui.postMessage({
      type: 'EXPORT_ERROR',
      message: `Unexpected error: ${toErrorMessage(error)}`,
    });
  }
};

function sendSelectionUpdate() {
  const parsed = parseCurrentSelection();

  figma.ui.postMessage({
    type: 'SELECTION_UPDATE',
    frames: parsed.frames,
    ignored: parsed.ignored,
    presets: APP_STORE_PRESETS,
  });
}

function parseCurrentSelection() {
  const selectedNodes = figma.currentPage.selection;
  const frames = [];
  const ignored = [];

  for (const node of selectedNodes) {
    if (node.type === 'FRAME') {
      frames.push({
        id: node.id,
        name: node.name,
        width: Math.round(node.width),
        height: Math.round(node.height),
      });
    } else {
      ignored.push({ id: node.id, name: node.name, type: node.type });
    }
  }

  return { frames, ignored };
}

async function handleExportRequest(message) {
  const selectedFrameIds = Array.isArray(message.selectedFrameIds) ? message.selectedFrameIds : [];
  const deliveryMode = message.deliveryMode === 'zip' ? 'zip' : 'png';
  const settings = normalizeSettings(message.settings || {});

  const frames = resolveFramesFromIds(selectedFrameIds);

  if (frames.length === 0) {
    figma.ui.postMessage({
      type: 'EXPORT_ERROR',
      message: 'No FRAME nodes selected. Please select one or more frames and try again.',
    });
    return;
  }

  const batchTimestamp = formatTimestamp(new Date());
  const exportedFiles = [];
  const failures = [];

  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index];
    figma.ui.postMessage({
      type: 'EXPORT_PROGRESS',
      message: `Exporting ${index + 1}/${frames.length}… ${frame.name}`,
      current: index + 1,
      total: frames.length,
    });

    try {
      const exported = await exportFrameAsPng(frame, settings, batchTimestamp);
      exportedFiles.push(exported);
    } catch (error) {
      failures.push({ frameName: frame.name, message: toErrorMessage(error) });
    }
  }

  if (exportedFiles.length === 0) {
    const combinedFailure = failures
      .map((entry) => `${entry.frameName}: ${entry.message}`)
      .join('\n');

    figma.ui.postMessage({
      type: 'EXPORT_ERROR',
      message: `Export failed for all selected frames.\n${combinedFailure}`,
    });
    return;
  }

  figma.ui.postMessage({
    type: 'EXPORT_COMPLETE',
    deliveryMode,
    files: exportedFiles,
    failures,
    summary: `Exported ${exportedFiles.length} PNG${exportedFiles.length === 1 ? '' : 's'}`,
  });

  figma.notify(`Exported ${exportedFiles.length} PNG${exportedFiles.length === 1 ? '' : 's'}.`);
}

function resolveFramesFromIds(ids) {
  const frames = [];

  for (const id of ids) {
    const node = figma.getNodeById(id);
    if (node && node.type === 'FRAME') {
      frames.push(node);
    }
  }

  return frames;
}

function normalizeSettings(raw) {
  const resizeMode =
    raw.resizeMode === 'width' || raw.resizeMode === 'exact' ? raw.resizeMode : 'height';

  const pixelMode = raw.pixelMode === 'scaled' ? 'scaled' : 'exact';
  const scaleMultiplier = raw.scaleMultiplier === 2 || raw.scaleMultiplier === 3 ? raw.scaleMultiplier : 1;

  const backgroundMode =
    raw.backgroundMode === 'transparent' || raw.backgroundMode === 'solid'
      ? raw.backgroundMode
      : 'original';

  const parsedWidth = toPositiveNumber(raw.targetWidth);
  const parsedHeight = toPositiveNumber(raw.targetHeight);

  return {
    resizeMode,
    targetWidth: parsedWidth,
    targetHeight: parsedHeight,
    pixelMode,
    scaleMultiplier,
    backgroundMode,
    backgroundHex: typeof raw.backgroundHex === 'string' ? raw.backgroundHex : '#FFFFFF',
    filenameSuffix: typeof raw.filenameSuffix === 'string' ? raw.filenameSuffix.trim() : '',
  };
}

async function exportFrameAsPng(frame, settings, timestamp) {
  const exportPlan = buildExportPlan(frame, settings);

  let workingNode = frame;
  let temporaryNode = null;

  const needsClone = true;

  try {
    if (needsClone) {
      temporaryNode = frame.clone();
      temporaryNode.name = `${frame.name}__EXPORT_TMP`;
      workingNode = temporaryNode;

      applyResizePlan(workingNode, exportPlan);

      applyBackgroundMode(workingNode, settings.backgroundMode, settings.backgroundHex);
    }

    const pngBytes = await workingNode.exportAsync({
      format: 'PNG',
      constraint: {
        type: 'SCALE',
        value: exportPlan.exportScale,
      },
    });

    const filename = buildExportFilename({
      frameName: frame.name,
      width: exportPlan.outputWidth,
      height: exportPlan.outputHeight,
      timestamp,
      suffix: settings.filenameSuffix,
    });

    return {
      filename,
      width: exportPlan.outputWidth,
      height: exportPlan.outputHeight,
      bytes: pngBytes,
    };
  } finally {
    if (temporaryNode && !temporaryNode.removed) {
      temporaryNode.remove();
    }
  }
}

function buildExportPlan(frame, settings) {
  const frameWidth = Math.max(1, frame.width);
  const frameHeight = Math.max(1, frame.height);
  const scaleMultiplier = settings.pixelMode === 'scaled' ? settings.scaleMultiplier : 1;

  if (settings.resizeMode === 'exact') {
    const baseWidth = Math.max(1, Math.round(settings.targetWidth || frameWidth));
    const baseHeight = Math.max(1, Math.round(settings.targetHeight || frameHeight));

    return {
      baseWidth,
      baseHeight,
      preserveAspect: false,
      uniformScale: null,
      exportScale: scaleMultiplier,
      outputWidth: Math.max(1, Math.round(baseWidth * scaleMultiplier)),
      outputHeight: Math.max(1, Math.round(baseHeight * scaleMultiplier)),
    };
  }

  if (settings.resizeMode === 'width') {
    const targetWidth = Math.max(1, Math.round(settings.targetWidth || frameWidth));
    const baseScale = targetWidth / frameWidth;
    const baseHeight = Math.max(1, Math.round(frameHeight * baseScale));

    return {
      baseWidth: targetWidth,
      baseHeight,
      preserveAspect: true,
      uniformScale: baseScale,
      exportScale: scaleMultiplier,
      outputWidth: Math.max(1, Math.round(targetWidth * scaleMultiplier)),
      outputHeight: Math.max(1, Math.round(baseHeight * scaleMultiplier)),
    };
  }

  const targetHeight = Math.max(1, Math.round(settings.targetHeight || frameHeight));
  const baseScale = targetHeight / frameHeight;
  const baseWidth = Math.max(1, Math.round(frameWidth * baseScale));

  return {
    baseWidth,
    baseHeight: targetHeight,
    preserveAspect: true,
    uniformScale: baseScale,
    exportScale: scaleMultiplier,
    outputWidth: Math.max(1, Math.round(baseWidth * scaleMultiplier)),
    outputHeight: Math.max(1, Math.round(targetHeight * scaleMultiplier)),
  };
}

function applyResizePlan(frame, exportPlan) {
  if (
    exportPlan.preserveAspect &&
    typeof frame.rescale === 'function' &&
    Number.isFinite(exportPlan.uniformScale) &&
    exportPlan.uniformScale > 0
  ) {
    frame.rescale(exportPlan.uniformScale);

    if (
      Math.round(frame.width) !== exportPlan.baseWidth ||
      Math.round(frame.height) !== exportPlan.baseHeight
    ) {
      resizeFrameNode(frame, exportPlan.baseWidth, exportPlan.baseHeight);
    }
    return;
  }

  resizeFrameNode(frame, exportPlan.baseWidth, exportPlan.baseHeight);
}

function resizeFrameNode(frame, width, height) {
  if (typeof frame.resizeWithoutConstraints === 'function') {
    frame.resizeWithoutConstraints(width, height);
  } else {
    frame.resize(width, height);
  }
}

function applyBackgroundMode(frame, mode, hexColor) {
  if (mode === 'original') {
    return;
  }

  if (mode === 'transparent') {
    frame.fills = [];
    return;
  }

  if (mode === 'solid') {
    frame.fills = [hexToSolidPaint(hexColor)];
  }
}

function hexToSolidPaint(hexColor) {
  const hex = normalizeHex(hexColor);

  const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255;

  return {
    type: 'SOLID',
    color: { r, g, b },
    opacity: 1,
    visible: true,
    blendMode: 'NORMAL',
  };
}

function normalizeHex(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  const sixDigit = /^#?[0-9a-fA-F]{6}$/;

  if (!sixDigit.test(trimmed)) {
    return '#FFFFFF';
  }

  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

function toPositiveNumber(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  return numeric;
}

function buildExportFilename({ frameName, width, height, timestamp, suffix }) {
  const safeFrameName = sanitizeFilePart(frameName || 'Frame');
  const safeSuffix = sanitizeFilePart(suffix || '');

  const parts = [`${safeFrameName}`, `${width}x${height}`];
  if (safeSuffix) {
    parts.push(safeSuffix);
  }
  parts.push(timestamp);

  return `${parts.join('__')}.png`;
}

function sanitizeFilePart(value) {
  const cleaned = String(value)
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');

  if (!cleaned) {
    return '';
  }

  return cleaned.slice(0, 120);
}

function formatTimestamp(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');

  return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}

function toErrorMessage(error) {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  try {
    return JSON.stringify(error);
  } catch (error) {
    return 'Unknown error';
  }
}
