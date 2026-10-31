/**
 * Image processing utilities for Empirica.
 * Constrains avatar and banner uploads to max 1080p, preserving aspect ratio and converting to optimized WebP / JPEG data URLs.
 */

export const MAX_PFP_DIMENSION = 1080
export const MAX_RAW_FILE_SIZE_BYTES = 10 * 1024 * 1024 // 10 MB raw limit
export const MAX_BANNER_WIDTH = 1920
export const MAX_BANNER_HEIGHT = 1080

export interface ProcessedImage {
  dataUrl: string
  width: number
  height: number
  originalSize: number
  processedSize: number
}

export async function processAvatarImage(file: File): Promise<ProcessedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (PNG, JPG, WebP, GIF).')
  }

  if (file.size > MAX_RAW_FILE_SIZE_BYTES) {
    throw new Error('Image file is too large. Please select an image under 10MB.')
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = (e) => {
      const src = e.target?.result as string
      if (!src) {
        reject(new Error('Failed to read image file.'))
        return
      }

      const img = new Image()
      img.onload = () => {
        let width = img.naturalWidth || img.width
        let height = img.naturalHeight || img.height

        if (!width || !height) {
          reject(new Error('Could not read image dimensions.'))
          return
        }

        if (width > MAX_PFP_DIMENSION || height > MAX_PFP_DIMENSION) {
          if (width > height) {
            height = Math.round((height * MAX_PFP_DIMENSION) / width)
            width = MAX_PFP_DIMENSION
          } else {
            width = Math.round((width * MAX_PFP_DIMENSION) / height)
            height = MAX_PFP_DIMENSION
          }
        }

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height

        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Canvas rendering is not supported on this browser.'))
          return
        }

        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, width, height)

        let outputDataUrl = ''
        try {
          outputDataUrl = canvas.toDataURL('image/webp', 0.88)
        } catch {
          outputDataUrl = canvas.toDataURL('image/jpeg', 0.88)
        }

        resolve({
          dataUrl: outputDataUrl,
          width,
          height,
          originalSize: file.size,
          processedSize: Math.round((outputDataUrl.length * 3) / 4),
        })
      }

      img.onerror = () => {
        reject(new Error('Failed to parse image. The file may be corrupt.'))
      }

      img.src = src
    }

    reader.onerror = () => {
      reject(new Error('Error reading image file.'))
    }

    reader.readAsDataURL(file)
  })
}

export const MAX_COURSE_BANNER_WIDTH = 1200
export const MAX_COURSE_BANNER_HEIGHT = 675

/**
 * Course banners are shown as wide cards, so crop to 16:9 and resize once.
 * Keeping the output small also keeps the data URL inside a D1 row.
 */
export async function processCourseBannerImage(file: File): Promise<ProcessedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (PNG, JPG, WebP, GIF).')
  }

  if (file.size > MAX_RAW_FILE_SIZE_BYTES) {
    throw new Error('Banner image is too large. Please select an image under 10MB.')
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = (e) => {
      const src = e.target?.result as string
      if (!src) {
        reject(new Error('Failed to read image file.'))
        return
      }

      const img = new Image()
      img.onload = () => {
        const width = img.naturalWidth || img.width
        const height = img.naturalHeight || img.height

        if (!width || !height) {
          reject(new Error('Could not read image dimensions.'))
          return
        }

        // Center-crop the source to 16:9 before scaling down.
        const targetAspect = MAX_COURSE_BANNER_WIDTH / MAX_COURSE_BANNER_HEIGHT
        let sourceWidth = width
        let sourceHeight = Math.round(width / targetAspect)
        let sourceX = 0
        let sourceY = Math.round((height - sourceHeight) / 2)
        if (sourceHeight > height) {
          sourceHeight = height
          sourceWidth = Math.round(height * targetAspect)
          sourceX = Math.round((width - sourceWidth) / 2)
          sourceY = 0
        }

        const canvas = document.createElement('canvas')
        canvas.width = MAX_COURSE_BANNER_WIDTH
        canvas.height = MAX_COURSE_BANNER_HEIGHT

        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Canvas rendering is not supported on this browser.'))
          return
        }

        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(
          img,
          sourceX,
          sourceY,
          sourceWidth,
          sourceHeight,
          0,
          0,
          canvas.width,
          canvas.height,
        )

        let outputDataUrl = ''
        try {
          outputDataUrl = canvas.toDataURL('image/webp', 0.8)
        } catch {
          outputDataUrl = canvas.toDataURL('image/jpeg', 0.8)
        }

        resolve({
          dataUrl: outputDataUrl,
          width: canvas.width,
          height: canvas.height,
          originalSize: file.size,
          processedSize: Math.round((outputDataUrl.length * 3) / 4),
        })
      }

      img.onerror = () => {
        reject(new Error('Failed to parse image. The file may be corrupt.'))
      }

      img.src = src
    }

    reader.onerror = () => {
      reject(new Error('Error reading image file.'))
    }

    reader.readAsDataURL(file)
  })
}

export async function processBannerImage(file: File): Promise<ProcessedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (PNG, JPG, WebP, GIF).')
  }

  if (file.size > MAX_RAW_FILE_SIZE_BYTES) {
    throw new Error('Banner image is too large. Please select an image under 10MB.')
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = (e) => {
      const src = e.target?.result as string
      if (!src) {
        reject(new Error('Failed to read image file.'))
        return
      }

      const img = new Image()
      img.onload = () => {
        const width = img.naturalWidth || img.width
        const height = img.naturalHeight || img.height

        if (!width || !height) {
          reject(new Error('Could not read image dimensions.'))
          return
        }

        const scale = Math.min(1, MAX_BANNER_WIDTH / width, MAX_BANNER_HEIGHT / height)
        const targetWidth = Math.round(width * scale)
        const targetHeight = Math.round(height * scale)

        const canvas = document.createElement('canvas')
        canvas.width = targetWidth
        canvas.height = targetHeight

        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Canvas rendering is not supported on this browser.'))
          return
        }

        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight)

        let outputDataUrl = ''
        try {
          outputDataUrl = canvas.toDataURL('image/webp', 0.85)
        } catch {
          outputDataUrl = canvas.toDataURL('image/jpeg', 0.85)
        }

        resolve({
          dataUrl: outputDataUrl,
          width: targetWidth,
          height: targetHeight,
          originalSize: file.size,
          processedSize: Math.round((outputDataUrl.length * 3) / 4),
        })
      }

      img.onerror = () => {
        reject(new Error('Failed to parse image. The file may be corrupt.'))
      }

      img.src = src
    }

    reader.onerror = () => {
      reject(new Error('Error reading image file.'))
    }

    reader.readAsDataURL(file)
  })
}
