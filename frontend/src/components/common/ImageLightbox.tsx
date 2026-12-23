import { useTranslation } from 'react-i18next';
import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Download,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ImageOff,
} from 'lucide-react';
import { LightboxImage } from '../../hooks/useLightbox';
import styles from './ImageLightbox.module.css';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export interface ImageLightboxProps {
  isOpen: boolean;
  images: LightboxImage[];
  currentIndex: number;
  scale?: number;
  position?: { x: number; y: number };
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSelectIndex: (index: number) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onResetZoom?: () => void;
  onWheel?: (e: React.WheelEvent | WheelEvent) => void;
  onPinch?: (scaleDelta: number) => void;
  onPositionChange?: (pos: { x: number; y: number }) => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  isOpen,
  images,
  currentIndex,
  scale = 1,
  position = { x: 0, y: 0 },
  onClose,
  onPrev,
  onNext,
  onSelectIndex,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onWheel,
  onPinch,
  onPositionChange
}) => {
  const { t } = useTranslation();
  const touchDistanceRef = useRef<number | null>(null);
  const [mainLoaded, setMainLoaded] = useState(false);
  const [mainError, setMainError] = useState(false);
  const [thumbErrors, setThumbErrors] = useState<Record<string, boolean>>({});

  const currentImage = images[currentIndex] || null;
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen && !!currentImage);

  // Reset main-image load/error state whenever the active asset changes.
  useEffect(() => {
    setMainLoaded(false);
    setMainError(false);
  }, [currentImage?.url, currentIndex]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        onPrev();
      } else if (e.key === 'ArrowRight') {
        onNext();
      } else if (e.key === '+' || e.key === '=') {
        onZoomIn?.();
      } else if (e.key === '-') {
        onZoomOut?.();
      } else if (e.key === '0') {
        onResetZoom?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onPrev, onNext, onZoomIn, onZoomOut, onResetZoom]);

  // Touch Pinch gesture handling
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      touchDistanceRef.current = dist;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && touchDistanceRef.current !== null) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const delta = (dist - touchDistanceRef.current) / 150;
      touchDistanceRef.current = dist;
      onPinch?.(delta);
    }
  };

  const handleTouchEnd = () => {
    touchDistanceRef.current = null;
  };

  // Image Download
  const handleDownload = async () => {
    if (!currentImage) return;
    try {
      const response = await fetch(currentImage.url);
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = currentImage.title || `design-output-${currentIndex + 1}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    } catch {
      const link = document.createElement('a');
      link.href = currentImage.url;
      link.download = currentImage.title || `design-output-${currentIndex + 1}.png`;
      link.target = '_blank';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  if (!isOpen || !currentImage) return null;

  const formattedScale = `${Math.round(scale * 100)}%`;

  return (
    <AnimatePresence>
      <motion.div
        ref={dialogRef}
        className={styles.overlay}
        role="dialog"
        aria-modal="true"
        aria-label={currentImage.title || t('a11y.imageViewer')}
        data-testid="lightbox-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {/* Header / Toolbar */}
        <div className={styles.header} data-testid="lightbox-header">
          <div className={styles.titleArea}>
            {images.length > 0 && (
              <span className={styles.counterBadge} data-testid="image-counter">
                {currentIndex + 1} / {images.length}
              </span>
            )}
            {currentImage.title && (
              <span className={styles.imageTitle} title={currentImage.title}>
                {currentImage.title}
              </span>
            )}
          </div>

          <div className={styles.toolbar}>
            {onZoomOut && (
              <button
                className={styles.iconBtn}
                onClick={onZoomOut}
                title={t('a11y.zoomOut')}
                aria-label={t('a11y.zoomOut')}
                data-testid="zoom-out-btn"
                disabled={scale <= 1}
              >
                <ZoomOut size={18} />
              </button>
            )}

            {onResetZoom && (
              <button
                className={styles.iconBtn}
                onClick={onResetZoom}
                title={t('a11y.resetZoom')}
                aria-label={t('a11y.resetZoom')}
                data-testid="zoom-reset-btn"
              >
                <RotateCcw size={16} style={{ marginRight: 6 }} />
                <span>{formattedScale}</span>
              </button>
            )}

            {onZoomIn && (
              <button
                className={styles.iconBtn}
                onClick={onZoomIn}
                title={t('a11y.zoomIn')}
                aria-label={t('a11y.zoomIn')}
                data-testid="zoom-in-btn"
              >
                <ZoomIn size={18} />
              </button>
            )}

            <button
              className={styles.iconBtn}
              onClick={handleDownload}
              title={t('a11y.downloadImage')}
              aria-label={t('a11y.downloadImage')}
              data-testid="download-btn"
            >
              <Download size={18} />
            </button>

            <button
              className={`${styles.iconBtn} ${styles.closeBtn}`}
              onClick={onClose}
              title={t('a11y.closeLightbox')}
              aria-label={t('a11y.closeLightbox')}
              data-testid="close-btn"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Main Viewing Stage */}
        <div
          className={styles.mainStage}
          onWheel={onWheel}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          {/* Navigation Chevron Left */}
          {images.length > 1 && (
            <button
              className={`${styles.navBtn} ${styles.navBtnLeft}`}
              onClick={(e) => {
                e.stopPropagation();
                onPrev();
              }}
              title={t('a11y.previousImage')}
              data-testid="prev-btn"
            >
              <ChevronLeft size={24} />
            </button>
          )}

          {/* Draggable & Zoomable Image Wrapper */}
          <div className={styles.imageWrapper}>
            {mainError ? (
              <div
                className={styles.imageError}
                role="img"
                aria-label={t('a11y.imageLoadFailed', {
                  defaultValue: 'Image failed to load',
                })}
                data-testid="lightbox-image-error"
              >
                <ImageOff size={32} aria-hidden="true" />
                <span>{t('a11y.imageLoadFailed', { defaultValue: 'Image failed to load' })}</span>
              </div>
            ) : (
              <>
                {!mainLoaded && (
                  <div
                    className={styles.imagePlaceholder}
                    data-testid="lightbox-image-placeholder"
                    aria-hidden="true"
                  />
                )}
                <motion.img
                  key={currentImage.url}
                  src={currentImage.url}
                  alt={currentImage.alt || currentImage.title || t('a11y.designAsset')}
                  className={`${styles.lightboxImage} ${
                    mainLoaded ? styles.lightboxImageLoaded : styles.lightboxImageLoading
                  }`}
                  data-testid="lightbox-image"
                  width={1200}
                  height={800}
                  loading="lazy"
                  decoding="async"
                  drag={scale > 1}
                  dragConstraints={{ left: -1000, right: 1000, top: -1000, bottom: 1000 }}
                  dragElastic={0.1}
                  animate={{
                    scale: scale,
                    x: scale > 1 ? position.x : 0,
                    y: scale > 1 ? position.y : 0,
                  }}
                  onLoad={() => {
                    setMainLoaded(true);
                    setMainError(false);
                  }}
                  onError={() => {
                    setMainError(true);
                    setMainLoaded(false);
                  }}
                  onDragEnd={(_, info) => {
                    if (scale > 1 && onPositionChange) {
                      onPositionChange({
                        x: position.x + info.offset.x,
                        y: position.y + info.offset.y,
                      });
                    }
                  }}
                  transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                />
              </>
            )}
          </div>

          {/* Navigation Chevron Right */}
          {images.length > 1 && (
            <button
              className={`${styles.navBtn} ${styles.navBtnRight}`}
              onClick={(e) => {
                e.stopPropagation();
                onNext();
              }}
              title={t('a11y.nextImage')}
              data-testid="next-btn"
            >
              <ChevronRight size={24} />
            </button>
          )}
        </div>

        {/* Thumbnails Bar (for multi-image outputs) */}
        {images.length > 1 && (
          <div className={styles.thumbnailsBar} data-testid="thumbnails-bar">
            {images.map((img, idx) => {
              const thumbKey = `${img.url}-${idx}`;
              const thumbFailed = Boolean(thumbErrors[thumbKey]);
              return (
                <div
                  key={thumbKey}
                  className={`${styles.thumbItem} ${idx === currentIndex ? styles.thumbActive : ''}`}
                  onClick={() => onSelectIndex(idx)}
                  data-testid={`thumb-${idx}`}
                >
                  {thumbFailed ? (
                    <div
                      className={styles.thumbError}
                      data-testid={`thumb-error-${idx}`}
                      aria-label={t('a11y.imageLoadFailed', {
                        defaultValue: 'Image failed to load',
                      })}
                      role="img"
                    >
                      <ImageOff size={16} aria-hidden="true" />
                    </div>
                  ) : (
                    <img
                      src={img.url}
                      alt={img.title || t('a11y.thumbnail', { index: idx + 1 })}
                      className={styles.thumbImg}
                      width={96}
                      height={72}
                      loading="lazy"
                      decoding="async"
                      data-testid={`thumb-img-${idx}`}
                      onError={() =>
                        setThumbErrors((prev) => ({ ...prev, [thumbKey]: true }))
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );
};

export default ImageLightbox;
