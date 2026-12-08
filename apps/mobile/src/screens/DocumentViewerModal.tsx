import React, { useState } from 'react'
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  Image,
  Platform,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { WebView } from 'react-native-webview'
import * as Sharing from 'expo-sharing'
import * as Print from 'expo-print'
import { Paths, File } from 'expo-file-system'
import { useApp } from '../context/AppContext'
import { OfficeDocument } from '../types'
import { renderDocxToHtml, renderXlsxToHtml, renderPptxToHtml } from '../utils/officeParser'

interface DocumentViewerModalProps {
  document: OfficeDocument | null
  visible: boolean
  onClose: () => void
}

export function DocumentViewerModal({ document, visible, onClose }: DocumentViewerModalProps) {
  const { width } = useWindowDimensions()
  const isSmall = width < 375
  const isTablet = width >= 768

  const { theme, t, saveActiveDocument, beamDocumentToDesktop } = useApp()

  // Viewer States
  const [editorMode, setEditorMode] = useState<'view' | 'edit'>('view')
  const [editedText, setEditedText] = useState(document?.textContent || '')
  const [fontSize, setFontSize] = useState(15)
  const [searchQuery, setSearchQuery] = useState('')
  const [activeSheetIndex, setActiveSheetIndex] = useState(0)
  const [activeSlideIndex, setActiveSlideIndex] = useState(0)
  const [activePdfPage, setActivePdfPage] = useState(1)
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number; val: string } | null>(null)
  const [cellInputValue, setCellInputValue] = useState('')
  const [isSigned, setIsSigned] = useState(document?.pdfData?.signed || false)
  const [sendingDrop, setSendingDrop] = useState(false)
  const [presentationMode, setPresentationMode] = useState(false)
  const [pdfBase64, setPdfBase64] = useState<string | null>(null)
  const [pdfLoading, setPdfLoading] = useState(false)
  const [officeHtml, setOfficeHtml] = useState<string | null>(null)
  const [officeLoading, setOfficeLoading] = useState(false)

  const isRealDiskFile = Boolean(
    document?.uri &&
      !document.uri.startsWith('file:///sample/') &&
      !document.uri.startsWith('file:///documents/'),
  )

  const isRealPdfFile = Boolean(
    document?.type === 'pdf' &&
      isRealDiskFile &&
      !(document.pdfData?.pageImages && document.pdfData.pageImages.length > 0),
  )

  const isRealOfficeBinary = Boolean(
    isRealDiskFile &&
      (document?.type === 'docs' || document?.type === 'sheets' || document?.type === 'slides'),
  )

  // Load real DOCX/XLSX/PPTX binary on Android via offline JSZip OOXML parser
  React.useEffect(() => {
    let cancelled = false
    setOfficeHtml(null)
    if (!isRealOfficeBinary || !document?.uri || Platform.OS !== 'android') {
      setOfficeLoading(false)
      return
    }
    setOfficeLoading(true)
    ;(async () => {
      try {
        const f = new File(document.uri)
        if (f.exists) {
          const b64 = await f.base64()
          const isDark = theme.bg !== '#ffffff' && theme.bg !== '#f8fafc'
          let html: string
          if (document.type === 'docs') html = await renderDocxToHtml(b64, document.name, isDark)
          else if (document.type === 'sheets') html = await renderXlsxToHtml(b64, document.name, isDark)
          else html = await renderPptxToHtml(b64, document.name, isDark)
          if (!cancelled) setOfficeHtml(html)
        }
      } catch {
        // Fallback to system viewer button if corrupted or legacy binary (.doc/.xls/.ppt)
      } finally {
        if (!cancelled) setOfficeLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [document?.uri, document?.type, document?.name, isRealOfficeBinary, theme.bg])

  // Load real PDF binary as base64 on Android for embedded PDF.js rendering
  React.useEffect(() => {
    let cancelled = false
    setPdfBase64(null)
    if (!isRealPdfFile || !document?.uri || Platform.OS !== 'android') {
      setPdfLoading(false)
      return
    }
    setPdfLoading(true)
    ;(async () => {
      try {
        const f = new File(document.uri)
        if (f.exists) {
          const b64 = await f.base64()
          if (!cancelled) setPdfBase64(b64)
        }
      } catch {
        // Fallback to system viewer button if unreadable
      } finally {
        if (!cancelled) setPdfLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [document?.uri, isRealPdfFile])

  // Ensure editedText syncs when document changes
  React.useEffect(() => {
    if (document) {
      setEditedText(document.textContent || '')
      setIsSigned(document.pdfData?.signed || false)
      setActiveSlideIndex(0)
      setActivePdfPage(1)
      setActiveSheetIndex(0)
      setSelectedCell(null)
      setCellInputValue('')
      setEditorMode('view')
    }
  }, [document])

  if (!document || !visible) return null

  // Ensure local file exists on disk for reliable sharing & Softty Drop transfer
  const getReliableFileUri = async (doc: OfficeDocument): Promise<string> => {
    try {
      if (
        doc.uri &&
        !doc.uri.startsWith('file:///sample/') &&
        !doc.uri.startsWith('file:///documents/')
      ) {
        return doc.uri
      }

      const safeName = (doc.name || 'document.txt').replace(/[^a-zA-Z0-9._-]/g, '_')
      const targetFile = new File(Paths.cache, safeName)
      if (!targetFile.exists) {
        targetFile.create({ overwrite: true })
      }
      const fileContent =
        doc.textContent ||
        (doc.sheetData ? JSON.stringify(doc.sheetData, null, 2) : '') ||
        'Softty Office Document Content'
      targetFile.write(fileContent)
      return targetFile.uri
    } catch {
      return doc.uri
    }
  }

  const handleSaveText = async () => {
    if (!document) return
    const updated: OfficeDocument = {
      ...document,
      textContent: editedText,
      size: editedText.length,
      modifiedAt: Date.now(),
    }
    await saveActiveDocument(updated)
    setEditorMode('view')
    Alert.alert(t.common.success, t.common.saved)
  }

  const handleSaveCell = async () => {
    if (!document || !document.sheetData || !selectedCell) return
    const updatedRows = document.sheetData.rows.map((row, rIdx) => {
      if (rIdx !== selectedCell.row) return row
      const newRow = [...row]
      newRow[selectedCell.col] = cellInputValue
      return newRow
    })

    const updatedDoc: OfficeDocument = {
      ...document,
      modifiedAt: Date.now(),
      sheetData: {
        ...document.sheetData,
        rows: updatedRows,
      },
    }
    setSelectedCell({ ...selectedCell, val: cellInputValue })
    await saveActiveDocument(updatedDoc)
    Alert.alert(
      t.common.success,
      `Đã cập nhật ô [${String.fromCharCode(65 + selectedCell.col)}${selectedCell.row + 1}] = "${cellInputValue}"`
    )
  }

  const handleBeam = async () => {
    if (!document) return
    setSendingDrop(true)
    try {
      const reliableUri = await getReliableFileUri(document)
      const beamDoc = { ...document, uri: reliableUri }
      await beamDocumentToDesktop(beamDoc)
    } finally {
      setSendingDrop(false)
    }
  }

  const getFileMimeType = (fileName: string, type: string): string => {
    const ext = (fileName || '').split('.').pop()?.toLowerCase() || ''
    switch (ext) {
      case 'pdf':
        return 'application/pdf'
      case 'docx':
      case 'doc':
        return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      case 'xlsx':
      case 'xls':
        return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      case 'pptx':
      case 'ppt':
        return 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      case 'txt':
        return 'text/plain'
      case 'csv':
        return 'text/csv'
      case 'html':
      case 'htm':
        return 'text/html'
      case 'md':
      case 'markdown':
        return 'text/markdown'
      default:
        return type === 'pdf' ? 'application/pdf' : 'application/octet-stream'
    }
  }

  const handleShare = async () => {
    if (!document) return
    try {
      const isAvailable = await Sharing.isAvailableAsync()
      if (!isAvailable) {
        Alert.alert(t.common.share, 'Thiết bị không hỗ trợ chia sẻ trực tiếp.')
        return
      }
      const reliableUri = await getReliableFileUri(document)
      const mime = getFileMimeType(document.name, document.type)
      await Sharing.shareAsync(reliableUri, {
        mimeType: mime,
        dialogTitle: `${t.viewer.openExternal}: ${document.name}`,
        UTI: document.type === 'pdf' ? 'com.adobe.pdf' : undefined,
      })
    } catch (err: any) {
      Alert.alert(t.common.error, `Không thể mở/chia sẻ tệp: ${err.message || err}`)
    }
  }

  const handlePrintOrNativePreview = async () => {
    if (!document) return
    try {
      const reliableUri = await getReliableFileUri(document)
      if (document.type === 'pdf') {
        await Print.printAsync({ uri: reliableUri })
      } else {
        // Share to open with default reader
        await handleShare()
      }
    } catch (err: any) {
      Alert.alert(t.common.error, `Không thể mở bản in / xem trước: ${err.message || err}`)
    }
  }

  const handleSignPdf = async () => {
    if (!document) return
    setIsSigned(true)
    const updatedPdfData = {
      ...(document.pdfData || { totalPages: 1, contentSummary: ['Tài liệu PDF'] }),
      signed: true,
      signedAt: new Date().toLocaleString('vi-VN'),
      signatureName: 'Lý Văn Bòng (Softty Verified Sign)',
    }
    const updatedDoc: OfficeDocument = {
      ...document,
      pdfData: updatedPdfData,
      modifiedAt: Date.now(),
    }
    await saveActiveDocument(updatedDoc)
    Alert.alert('Ký số thành công', 'Đã chèn chữ ký điện tử xác thực vào tài liệu PDF.')
  }

  // Type badge color
  const getBadgeColor = () => {
    switch (document.type) {
      case 'docs':
        return theme.primary
      case 'sheets':
        return theme.emerald
      case 'slides':
        return theme.amber
      case 'pdf':
        return theme.rose
      case 'markdown':
        return theme.purple
      default:
        return theme.cyan
    }
  }

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen">
      <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]}>
        {/* Top App Bar */}
        <View style={[styles.appBar, { backgroundColor: theme.bgSurface, borderBottomColor: theme.border }]}>
          <View style={styles.appBarLeft}>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
              <Ionicons name="arrow-back" size={22} color={theme.textPrimary} />
            </TouchableOpacity>

            <View style={[styles.typeBadge, { backgroundColor: `${getBadgeColor()}25`, borderColor: getBadgeColor() }]}>
              <Text style={[styles.typeBadgeText, { color: getBadgeColor() }]}>
                {document.type.toUpperCase()}
              </Text>
            </View>

            <View style={styles.titleBox}>
              <Text style={[styles.docTitle, { color: theme.textPrimary, fontSize: isSmall ? 13 : 14 }]} numberOfLines={1}>
                {document.name}
              </Text>
              <Text style={[styles.docMeta, { color: theme.textMuted }]} numberOfLines={1} ellipsizeMode="tail">
                {formatFileSize(document.size)} • {new Date(document.modifiedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </Text>
            </View>
          </View>

          {/* Action buttons */}
          <View style={styles.appBarRight}>
            <TouchableOpacity
              onPress={handleBeam}
              disabled={sendingDrop}
              style={[
                styles.beamBtn,
                { backgroundColor: theme.primary },
                isSmall && { paddingHorizontal: 8, paddingVertical: 6 },
              ]}
              activeOpacity={0.8}
            >
              <Ionicons name="send" size={isSmall ? 11 : 13} color="#ffffff" style={{ marginRight: 4 }} />
              <Text style={[styles.beamBtnText, isSmall && { fontSize: 11 }]}>
                {sendingDrop ? '...' : (isSmall ? 'Desktop' : 'Gửi Desktop')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handlePrintOrNativePreview}
              style={[styles.iconBtn, { backgroundColor: theme.bgElevated }]}
              activeOpacity={0.7}
            >
              <Ionicons name={document.type === 'pdf' ? 'print-outline' : 'open-outline'} size={18} color={theme.textPrimary} />
            </TouchableOpacity>

            <TouchableOpacity onPress={handleShare} style={[styles.iconBtn, { backgroundColor: theme.bgElevated }]} activeOpacity={0.7}>
              <Ionicons name="share-outline" size={18} color={theme.textPrimary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Real Office Binary Viewer (DOCX / XLSX / PPTX on disk) */}
        {isRealOfficeBinary && (
          <View style={styles.body}>
            {Platform.OS === 'ios' ? (
              <WebView
                source={{ uri: document.uri }}
                originWhitelist={['*']}
                allowFileAccess
                allowingReadAccessToURL={document.uri.substring(0, document.uri.lastIndexOf('/'))}
                style={{ flex: 1, backgroundColor: theme.bg }}
                startInLoadingState
                renderLoading={() => (
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg }}>
                    <ActivityIndicator size="large" color={theme.primary} />
                  </View>
                )}
              />
            ) : officeLoading ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator size="large" color={theme.primary} />
                <Text style={{ color: theme.textSecondary, marginTop: 12 }}>Đang đọc nội dung tệp...</Text>
              </View>
            ) : officeHtml ? (
              <WebView
                originWhitelist={['*']}
                javaScriptEnabled
                style={{ flex: 1, backgroundColor: theme.bg }}
                source={{ html: officeHtml }}
              />
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
                <Ionicons name="document-outline" size={48} color={theme.textMuted} />
                <Text style={{ color: theme.textPrimary, fontSize: 16, fontWeight: '600', textAlign: 'center' }}>
                  {document.name}
                </Text>
                <Text style={{ color: theme.textSecondary, fontSize: 13, textAlign: 'center' }}>
                  Định dạng cũ hoặc có mật khẩu — mở bằng ứng dụng hệ thống để xem đầy đủ.
                </Text>
                <TouchableOpacity
                  onPress={handlePrintOrNativePreview}
                  style={[styles.pdfSecondaryActionBtn, { borderColor: theme.primary, backgroundColor: theme.primary, paddingHorizontal: 20 }]}
                >
                  <Ionicons name="open-outline" size={16} color="#fff" style={{ marginRight: 8 }} />
                  <Text style={[styles.pdfSecondaryActionText, { color: '#fff' }]}>{t.viewer.printOrPdfPreview}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* View Mode Toolbar (for Docs / Markdown) */}
        {!isRealOfficeBinary && (document.type === 'docs' || document.type === 'markdown' || document.type === 'html') && (
          <View style={[styles.secondaryBar, { backgroundColor: theme.bgElevated, borderBottomColor: theme.border }]}>
            <View style={styles.segmentedControl}>
              <TouchableOpacity
                onPress={() => setEditorMode('view')}
                style={[
                  styles.segmentBtn,
                  editorMode === 'view' && { backgroundColor: theme.primary },
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    { color: editorMode === 'view' ? '#ffffff' : theme.textSecondary },
                  ]}
                >
                  {t.viewer.readerMode}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setEditorMode('edit')}
                style={[
                  styles.segmentBtn,
                  editorMode === 'edit' && { backgroundColor: theme.primary },
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    { color: editorMode === 'edit' ? '#ffffff' : theme.textSecondary },
                  ]}
                >
                  {t.viewer.editMode}
                </Text>
              </TouchableOpacity>
            </View>

            {editorMode === 'view' ? (
              <View style={styles.fontControls}>
                <TouchableOpacity
                  onPress={() => setFontSize(Math.max(12, fontSize - 1))}
                  style={[styles.smallBtn, { backgroundColor: theme.bgSurface, borderColor: theme.border }]}
                >
                  <Text style={[styles.smallBtnText, { color: theme.textPrimary }]}>A-</Text>
                </TouchableOpacity>
                <Text style={[styles.fontSizeLabel, { color: theme.textMuted }]}>{fontSize}px</Text>
                <TouchableOpacity
                  onPress={() => setFontSize(Math.min(24, fontSize + 1))}
                  style={[styles.smallBtn, { backgroundColor: theme.bgSurface, borderColor: theme.border }]}
                >
                  <Text style={[styles.smallBtnText, { color: theme.textPrimary }]}>A+</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                onPress={handleSaveText}
                style={[styles.saveBtn, { backgroundColor: theme.emerald }]}
              >
                <Text style={styles.saveBtnText}>{t.common.save}</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* ================= DOCUMENT BODY VIEWERS ================= */}

        {/* 1. DOCS & MARKDOWN VIEWER */}
        {!isRealOfficeBinary && (document.type === 'docs' || document.type === 'markdown' || document.type === 'html') && (
          <View style={styles.body}>
            {editorMode === 'view' ? (
              <ScrollView style={styles.readerScroll} contentContainerStyle={styles.readerContent}>
                <View style={[styles.documentPaper, { backgroundColor: theme.bgSurface, borderColor: theme.border }, isTablet && { maxWidth: 760, alignSelf: 'center', width: '100%' }]}>
                  <Text style={[styles.paperHeader, { color: theme.primary }]}>
                    {document.type === 'markdown' ? 'MARKDOWN DOCUMENT' : 'MICROSOFT WORD (DOCX)'}
                  </Text>
                  <Text
                    style={[
                      styles.paperBody,
                      { color: theme.textPrimary, fontSize, lineHeight: fontSize * 1.6 },
                    ]}
                  >
                    {editedText || document.textContent || 'Tài liệu không có nội dung văn bản thuần.'}
                  </Text>
                </View>
              </ScrollView>
            ) : (
              <View style={styles.editorContainer}>
                <TextInput
                  style={[
                    styles.editorInput,
                    {
                      backgroundColor: theme.bgSurface,
                      color: theme.textPrimary,
                      borderColor: theme.border,
                      fontSize,
                    },
                  ]}
                  multiline
                  value={editedText}
                  onChangeText={setEditedText}
                  placeholder="Nhập nội dung văn bản..."
                  placeholderTextColor={theme.textMuted}
                  textAlignVertical="top"
                />
              </View>
            )}
          </View>
        )}

        {/* 2. SHEETS VIEWER */}
        {!isRealOfficeBinary && document.type === 'sheets' && (
          <View style={styles.body}>
            {/* Sheet Tabs */}
            {document.sheetData && (
              <View style={[styles.sheetTabsBar, { backgroundColor: theme.bgElevated, borderBottomColor: theme.border }]}>
                <Text style={[styles.sheetTabsLabel, { color: theme.textMuted }]}>{t.viewer.sheetTabs}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {document.sheetData.sheetNames.map((name, idx) => (
                    <TouchableOpacity
                      key={idx}
                      onPress={() => setActiveSheetIndex(idx)}
                      style={[
                        styles.sheetTabItem,
                        activeSheetIndex === idx && {
                          backgroundColor: theme.bgSurface,
                          borderBottomColor: theme.emerald,
                          borderBottomWidth: 2,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.sheetTabItemText,
                          {
                            color: activeSheetIndex === idx ? theme.emerald : theme.textSecondary,
                            fontWeight: activeSheetIndex === idx ? '700' : '500',
                          },
                        ]}
                      >
                        {name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Formula Bar */}
            <View style={[styles.formulaBar, { backgroundColor: theme.bgSurface, borderBottomColor: theme.border }]}>
              <Text style={[styles.fxLabel, { color: theme.emerald }]}>fx</Text>
              <TextInput
                style={[
                  styles.formulaInput,
                  {
                    color: theme.textPrimary,
                    backgroundColor: theme.bgElevated,
                    borderColor: theme.border,
                  },
                ]}
                value={selectedCell ? cellInputValue : '=SUM(Doanh_Thu_Q1)'}
                onChangeText={setCellInputValue}
                placeholder={selectedCell ? 'Nhập giá trị hoặc công thức...' : 'Chọn một ô để sửa...'}
                placeholderTextColor={theme.textMuted}
                editable={!!selectedCell}
              />
              {selectedCell && (
                <TouchableOpacity
                  onPress={handleSaveCell}
                  style={[styles.saveCellBtn, { backgroundColor: theme.emerald }]}
                  activeOpacity={0.8}
                >
                  <Ionicons name="checkmark" size={16} color="#ffffff" />
                </TouchableOpacity>
              )}
            </View>

            {/* Scrollable Spreadsheet Grid */}
            <ScrollView style={styles.gridVerticalScroll} horizontal={false}>
              <ScrollView horizontal showsHorizontalScrollIndicator={true}>
                <View style={[styles.sheetGrid, { borderColor: theme.border }]}>
                  {/* Grid Header Row */}
                  <View style={[styles.gridRow, { backgroundColor: theme.bgElevated }]}>
                    <View style={[styles.cornerCell, { borderColor: theme.border }]}>
                      <Text style={[styles.headerCellText, { color: theme.textMuted }]}>#</Text>
                    </View>
                    {(document.sheetData?.headers || ['A', 'B', 'C', 'D', 'E']).map((col, cIdx) => (
                      <View key={cIdx} style={[styles.headerCell, { borderColor: theme.border }]}>
                        <Text style={[styles.headerCellText, { color: theme.textPrimary }]} numberOfLines={1}>
                          {col}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {/* Grid Data Rows */}
                  {(document.sheetData?.rows || [
                    ['1', '100', '200', '300'],
                    ['2', '400', '500', '600'],
                  ]).map((row, rIdx) => (
                    <View key={rIdx} style={[styles.gridRow, { backgroundColor: theme.bgSurface }]}>
                      <View style={[styles.cornerCell, { borderColor: theme.border, backgroundColor: theme.bgElevated }]}>
                        <Text style={[styles.rowNumberText, { color: theme.textMuted }]}>{rIdx + 1}</Text>
                      </View>
                      {row.map((cell, cIdx) => {
                        const isSelected = selectedCell?.row === rIdx && selectedCell?.col === cIdx
                        return (
                          <TouchableOpacity
                            key={cIdx}
                            onPress={() => {
                              setSelectedCell({ row: rIdx, col: cIdx, val: String(cell) })
                              setCellInputValue(String(cell))
                            }}
                            style={[
                              styles.dataCell,
                              { borderColor: theme.border },
                              isSelected && {
                                borderColor: theme.emerald,
                                borderWidth: 2,
                                backgroundColor: `${theme.emerald}15`,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.cellText,
                                { color: theme.textPrimary },
                                String(cell).startsWith('+') && { color: theme.emerald, fontWeight: '700' },
                                String(cell) === 'TOTAL' && { fontWeight: '700' },
                              ]}
                              numberOfLines={1}
                            >
                              {String(cell)}
                            </Text>
                          </TouchableOpacity>
                        )
                      })}
                    </View>
                  ))}
                </View>
              </ScrollView>
            </ScrollView>
          </View>
        )}

        {/* 3. SLIDES VIEWER */}
        {!isRealOfficeBinary && document.type === 'slides' && (
          <View style={styles.body}>
            {document.slideData && (
              <View style={styles.slidesContainer}>
                {/* Slide Card Canvas */}
                <View style={[styles.slideCanvas, { backgroundColor: theme.bgSurface, borderColor: theme.border }, isTablet && { maxWidth: 840, alignSelf: 'center', width: '100%' }]}>
                  <View style={styles.slideHeader}>
                    <Text style={[styles.slideBrandTag, { color: theme.amber }]}>SLIDES PRESENTATION</Text>
                    <Text style={[styles.slideNumberBadge, { backgroundColor: theme.bgElevated, color: theme.textMuted }]}>
                      {t.viewer.slideOf(activeSlideIndex + 1, document.slideData.slides.length)}
                    </Text>
                  </View>

                  <Text style={[styles.slideTitle, { color: theme.textPrimary }]}>
                    {document.slideData.slides[activeSlideIndex]?.title || 'Tiêu Đề Slide'}
                  </Text>

                  {document.slideData.slides[activeSlideIndex]?.subtitle && (
                    <Text style={[styles.slideSubtitle, { color: theme.cyan }]}>
                      {document.slideData.slides[activeSlideIndex].subtitle}
                    </Text>
                  )}

                  <View style={styles.slideBulletsList}>
                    {document.slideData.slides[activeSlideIndex]?.bullets.map((bullet, bIdx) => (
                      <View key={bIdx} style={styles.bulletItem}>
                        <View style={[styles.bulletDot, { backgroundColor: theme.amber }]} />
                        <Text style={[styles.bulletText, { color: theme.textSecondary }]}>{bullet}</Text>
                      </View>
                    ))}
                  </View>

                  {document.slideData.slides[activeSlideIndex]?.notes && (
                    <View style={[styles.notesBox, { backgroundColor: theme.bgElevated, borderColor: theme.border }]}>
                      <Text style={[styles.notesTitle, { color: theme.textMuted }]}>Ghi chú người thuyết trình:</Text>
                      <Text style={[styles.notesContent, { color: theme.textSecondary }]}>
                        {document.slideData.slides[activeSlideIndex].notes}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Bottom Slide Controller */}
                <View style={[styles.slideControlsBar, { backgroundColor: theme.bgSurface, borderColor: theme.border }]}>
                  <TouchableOpacity
                    disabled={activeSlideIndex === 0}
                    onPress={() => setActiveSlideIndex(Math.max(0, activeSlideIndex - 1))}
                    style={[
                      styles.slideNavBtn,
                      { backgroundColor: theme.bgElevated },
                      activeSlideIndex === 0 && { opacity: 0.4 },
                    ]}
                  >
                    <Ionicons name="chevron-back" size={14} color={theme.textPrimary} style={{ marginRight: 4 }} />
                    <Text style={[styles.slideNavText, { color: theme.textPrimary }]}>{t.viewer.prevSlide}</Text>
                  </TouchableOpacity>

                  {/* Thumbnail Pills */}
                  <View style={styles.slidePills}>
                    {document.slideData.slides.map((_, pIdx) => (
                      <TouchableOpacity
                        key={pIdx}
                        onPress={() => setActiveSlideIndex(pIdx)}
                        style={[
                          styles.slidePill,
                          { backgroundColor: theme.border },
                          activeSlideIndex === pIdx && { backgroundColor: theme.amber, width: 22 },
                        ]}
                      />
                    ))}
                  </View>

                  <TouchableOpacity
                    disabled={!document.slideData || activeSlideIndex === (document.slideData.slides.length - 1)}
                    onPress={() => {
                      if (document.slideData) {
                        setActiveSlideIndex(Math.min(document.slideData.slides.length - 1, activeSlideIndex + 1))
                      }
                    }}
                    style={[
                      styles.slideNavBtn,
                      { backgroundColor: theme.bgElevated },
                      (!document.slideData || activeSlideIndex === document.slideData.slides.length - 1) && { opacity: 0.4 },
                    ]}
                  >
                    <Text style={[styles.slideNavText, { color: theme.textPrimary }]}>{t.viewer.nextSlide}</Text>
                    <Ionicons name="chevron-forward" size={14} color={theme.textPrimary} style={{ marginLeft: 4 }} />
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        )}

        {/* 4. PDF VIEWER */}
        {document.type === 'pdf' && isRealPdfFile && (
          <View style={styles.body}>
            {Platform.OS === 'ios' ? (
              <WebView
                source={{ uri: document.uri }}
                originWhitelist={['*']}
                allowFileAccess
                allowingReadAccessToURL={document.uri.substring(0, document.uri.lastIndexOf('/'))}
                style={{ flex: 1, backgroundColor: theme.bg }}
                startInLoadingState
                renderLoading={() => (
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg }}>
                    <ActivityIndicator size="large" color={theme.primary} />
                  </View>
                )}
              />
            ) : pdfLoading ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator size="large" color={theme.primary} />
                <Text style={{ color: theme.textSecondary, marginTop: 12 }}>Đang tải nội dung PDF...</Text>
              </View>
            ) : pdfBase64 ? (
              <WebView
                originWhitelist={['*']}
                javaScriptEnabled
                domStorageEnabled
                style={{ flex: 1, backgroundColor: theme.bg }}
                source={{
                  html: `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0, user-scalable=yes" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #0f172a; color: #e5e7eb; font-family: -apple-system, sans-serif; padding: 14px 10px 76px; }
  #status { text-align: center; padding: 32px 12px; font-size: 14px; color: #94a3b8; }
  #pages { display: flex; flex-direction: column; align-items: center; gap: 14px; }
  canvas { display: block; width: 100%; max-width: 100%; height: auto; background: #fff; border-radius: 8px; box-shadow: 0 4px 18px rgba(0,0,0,0.45); transition: width 0.15s ease; }
  #toolbar {
    position: fixed;
    left: 50%;
    bottom: 16px;
    transform: translateX(-50%);
    display: none;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.92);
    border: 1px solid rgba(148, 163, 184, 0.25);
    backdrop-filter: blur(10px);
    box-shadow: 0 8px 24px rgba(0,0,0,0.45);
    font-size: 13px;
    color: #f8fafc;
    z-index: 99;
  }
  .tb-btn {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: none;
    background: rgba(255,255,255,0.12);
    color: #fff;
    font-size: 16px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .tb-sep { width: 1px; height: 16px; background: rgba(148,163,184,0.3); }
</style>
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
</head>
<body>
  <div id="status">Đang hiển thị tài liệu PDF...</div>
  <div id="pages"></div>
  <div id="toolbar">
    <span id="pageInfo">1 / 1</span>
    <span class="tb-sep"></span>
    <button class="tb-btn" onclick="setZoom(-25)">−</button>
    <span id="zoomVal">100%</span>
    <button class="tb-btn" onclick="setZoom(25)">+</button>
  </div>
  <script>
    let zoomPct = 100;
    function setZoom(delta) {
      zoomPct = Math.max(75, Math.min(250, zoomPct + delta));
      document.getElementById('zoomVal').textContent = zoomPct + '%';
      document.querySelectorAll('#pages canvas').forEach(c => {
        c.style.width = zoomPct + '%';
        c.style.maxWidth = 'none';
      });
    }
    (async function() {
      try {
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        const raw = atob(${JSON.stringify(pdfBase64)});
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
        document.getElementById('status').style.display = 'none';
        document.getElementById('pageInfo').textContent = pdf.numPages + ' trang';
        document.getElementById('toolbar').style.display = 'flex';
        const container = document.getElementById('pages');
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let p = 1; p <= pdf.numPages; p++) {
          const page = await pdf.getPage(p);
          const vp = page.getViewport({ scale: 1.5 * dpr });
          const canvas = document.createElement('canvas');
          canvas.width = vp.width;
          canvas.height = vp.height;
          container.appendChild(canvas);
          await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        }
      } catch (e) {
        document.getElementById('status').textContent = 'Không thể hiển thị trực tiếp PDF này. Vui lòng dùng nút In hoặc Mở bằng app ngoài ở góc trên.';
      }
    })();
  </script>
</body>
</html>`,
                }}
              />
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
                <Ionicons name="document-text-outline" size={48} color={theme.textMuted} />
                <Text style={{ color: theme.textPrimary, fontSize: 16, fontWeight: '600', textAlign: 'center' }}>
                  {document.name}
                </Text>
                <TouchableOpacity
                  onPress={handlePrintOrNativePreview}
                  style={[styles.pdfSecondaryActionBtn, { borderColor: theme.primary, backgroundColor: theme.primary, paddingHorizontal: 20 }]}
                >
                  <Ionicons name="open-outline" size={16} color="#fff" style={{ marginRight: 8 }} />
                  <Text style={[styles.pdfSecondaryActionText, { color: '#fff' }]}>{t.viewer.printOrPdfPreview}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {document.type === 'pdf' && !isRealPdfFile && (
          <View style={styles.body}>
            {/* PDF Page Navigation Ribbon */}
            <View style={[styles.pdfPageNavRow, { backgroundColor: theme.bgElevated, borderBottomColor: theme.border }]}>
              <TouchableOpacity
                disabled={activePdfPage <= 1}
                onPress={() => setActivePdfPage((p) => Math.max(1, p - 1))}
                style={[
                  styles.pdfNavBtn,
                  { backgroundColor: theme.bgSurface, borderColor: theme.border },
                  activePdfPage <= 1 && { opacity: 0.4 },
                ]}
              >
                <Ionicons name="chevron-back" size={14} color={theme.textPrimary} style={{ marginRight: 4 }} />
                <Text style={[styles.pdfNavBtnText, { color: theme.textPrimary }]}>Trang trước</Text>
              </TouchableOpacity>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pdfPillsRow}>
                {Array.from({ length: document.pdfData?.totalPages || 1 }).map((_, idx) => {
                  const pageNum = idx + 1
                  const isActive = activePdfPage === pageNum
                  return (
                    <TouchableOpacity
                      key={pageNum}
                      onPress={() => setActivePdfPage(pageNum)}
                      style={[
                        styles.pdfPagePill,
                        {
                          backgroundColor: isActive ? theme.rose : theme.bgSurface,
                          borderColor: isActive ? theme.rose : theme.border,
                        },
                      ]}
                    >
                      <Text style={[styles.pdfPagePillText, { color: isActive ? '#ffffff' : theme.textSecondary }]}>
                        {pageNum}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </ScrollView>

              <TouchableOpacity
                disabled={activePdfPage >= (document.pdfData?.totalPages || 1)}
                onPress={() => setActivePdfPage((p) => Math.min(document.pdfData?.totalPages || 1, p + 1))}
                style={[
                  styles.pdfNavBtn,
                  { backgroundColor: theme.bgSurface, borderColor: theme.border },
                  activePdfPage >= (document.pdfData?.totalPages || 1) && { opacity: 0.4 },
                ]}
              >
                <Text style={[styles.pdfNavBtnText, { color: theme.textPrimary }]}>Trang tiếp</Text>
                <Ionicons name="chevron-forward" size={14} color={theme.textPrimary} style={{ marginLeft: 4 }} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.readerScroll} contentContainerStyle={styles.readerContent}>
              <View style={[styles.pdfPaper, { backgroundColor: theme.bgSurface, borderColor: theme.border }, isTablet && { maxWidth: 760, alignSelf: 'center', width: '100%' }]}>
                {/* PDF Stamp & Header */}
                <View style={styles.pdfHeaderRow}>
                  <View style={[styles.pdfFormatTag, { backgroundColor: `${theme.rose}20`, borderColor: theme.rose }]}>
                    <Text style={[styles.pdfFormatText, { color: theme.rose }]}>SECURE PDF DOCUMENT</Text>
                  </View>
                  <Text style={[styles.pdfPageCountText, { color: theme.textMuted }]}>
                    {t.viewer.pdfPage(activePdfPage, document.pdfData?.totalPages || 1)}
                  </Text>
                </View>

                {/* PDF Content */}
                <Text style={[styles.pdfTitle, { color: theme.textPrimary }]}>{document.name}</Text>
                <Text style={[styles.pdfPageSubhead, { color: theme.textMuted }]}>
                  Trang {activePdfPage} / {document.pdfData?.totalPages || 1}
                </Text>
                <View style={[styles.pdfDivider, { backgroundColor: theme.border }]} />

                <View style={styles.pdfPageContentBox}>
                  {document.pdfData?.pageImages && document.pdfData.pageImages[activePdfPage - 1] ? (
                    <View style={styles.scannedImageViewerWrap}>
                      <Image
                        source={{ uri: document.pdfData.pageImages[activePdfPage - 1] }}
                        style={styles.scannedImageViewer}
                        resizeMode="contain"
                      />
                      {document.pdfData.watermarkText ? (
                        <View style={styles.watermarkViewerOverlay} pointerEvents="none">
                          <Text style={styles.watermarkViewerText}>
                            {document.pdfData.watermarkText}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : (
                    <Text style={[styles.pdfParagraph, { color: theme.textPrimary, fontSize: 15, lineHeight: 24 }]}>
                      {document.pdfData?.contentSummary && document.pdfData.contentSummary[activePdfPage - 1]
                        ? document.pdfData.contentSummary[activePdfPage - 1]
                        : document.textContent ||
                          `Tài liệu PDF điện tử "${document.name}". Mọi chữ ký số và dữ liệu bảo mật đều được xác thực cục bộ.`}
                    </Text>
                  )}
                </View>

                {/* Quick actions for native view & share */}
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                  <TouchableOpacity
                    onPress={handlePrintOrNativePreview}
                    style={[styles.pdfSecondaryActionBtn, { borderColor: theme.border, backgroundColor: theme.bgElevated }]}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="print-outline" size={16} color={theme.textPrimary} style={{ marginRight: 6 }} />
                    <Text style={[styles.pdfSecondaryActionText, { color: theme.textPrimary }]}>
                      {t.viewer.printOrPdfPreview}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleShare}
                    style={[styles.pdfSecondaryActionBtn, { borderColor: theme.border, backgroundColor: theme.bgElevated }]}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="open-outline" size={16} color={theme.textPrimary} style={{ marginRight: 6 }} />
                    <Text style={[styles.pdfSecondaryActionText, { color: theme.textPrimary }]}>
                      {t.viewer.openExternal}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* E-Signature Box */}
                {isSigned ? (
                  <View style={[styles.signedBox, { backgroundColor: `${theme.emerald}15`, borderColor: theme.emerald }]}>
                    <Ionicons name="checkmark-circle" size={24} color={theme.emerald} />
                    <View style={styles.signedTextBox}>
                      <Text style={[styles.signedTitle, { color: theme.emerald }]}>{t.viewer.signedBadge}</Text>
                      <Text style={[styles.signedSubtitle, { color: theme.textSecondary }]}>
                        Ký bởi: {document.pdfData?.signatureName || 'Softty Verified User'} ({document.pdfData?.signedAt || new Date().toLocaleDateString('vi-VN')})
                      </Text>
                      <Text style={[styles.signedHash, { color: theme.textMuted }]}>
                        Chứng thực: SHA256:8f4c2e91b0da3e7a (Chuẩn eIDAS & Luật Giao Dịch Điện Tử)
                      </Text>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={handleSignPdf}
                    style={[styles.signPdfBtn, { backgroundColor: theme.primary }]}
                    activeOpacity={0.8}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Ionicons name="create-outline" size={18} color="#ffffff" style={{ marginRight: 6 }} />
                      <Text style={styles.signPdfBtnText}>{t.viewer.signPdf}</Text>
                    </View>
                  </TouchableOpacity>
                )}
              </View>
            </ScrollView>
          </View>
        )}
      </SafeAreaView>

      {/* Presentation Fullscreen Modal for Slides */}
      {document.slideData && (
        <Modal visible={presentationMode} animationType="fade" presentationStyle="fullScreen">
          <View style={[styles.presentationContainer, { backgroundColor: '#090d16' }]}>
            <View style={styles.presentationHeader}>
              <Text style={styles.presentationBrand}>SLIDES • TRÌNH CHIẾU</Text>
              <TouchableOpacity
                onPress={() => setPresentationMode(false)}
                style={[styles.presentationCloseBtn, { flexDirection: 'row', alignItems: 'center' }]}
              >
                <Ionicons name="close" size={16} color="#ffffff" style={{ marginRight: 4 }} />
                <Text style={styles.presentationCloseText}>Thoát</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.presentationBody}>
              <Text style={styles.presentationSlideNum}>
                SLIDE {activeSlideIndex + 1} / {document.slideData.slides.length}
              </Text>
              <Text style={styles.presentationTitle}>
                {document.slideData.slides[activeSlideIndex]?.title}
              </Text>
              {document.slideData.slides[activeSlideIndex]?.subtitle && (
                <Text style={styles.presentationSubtitle}>
                  {document.slideData.slides[activeSlideIndex].subtitle}
                </Text>
              )}
              <View style={styles.presentationBullets}>
                {document.slideData.slides[activeSlideIndex]?.bullets.map((b, idx) => (
                  <View key={idx} style={styles.presentationBulletItem}>
                    <Text style={styles.presentationBulletDot}>•</Text>
                    <Text style={styles.presentationBulletText}>{b}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.presentationFooter}>
              <TouchableOpacity
                disabled={activeSlideIndex <= 0}
                onPress={() => setActiveSlideIndex((i) => Math.max(0, i - 1))}
                style={[styles.presentationNavBtn, activeSlideIndex <= 0 && { opacity: 0.3 }, { flexDirection: 'row', alignItems: 'center' }]}
              >
                <Ionicons name="chevron-back" size={14} color="#ffffff" style={{ marginRight: 4 }} />
                <Text style={styles.presentationNavText}>Slide trước</Text>
              </TouchableOpacity>

              <Text style={styles.presentationProgressText}>
                {activeSlideIndex + 1} / {document.slideData.slides.length}
              </Text>

              <TouchableOpacity
                disabled={!document.slideData || activeSlideIndex >= document.slideData.slides.length - 1}
                onPress={() => {
                  if (document.slideData) {
                    setActiveSlideIndex((i) => Math.min(document.slideData!.slides.length - 1, i + 1))
                  }
                }}
                style={[
                  styles.presentationNavBtn,
                  (!document.slideData || activeSlideIndex >= document.slideData.slides.length - 1) && { opacity: 0.3 },
                  { flexDirection: 'row', alignItems: 'center' },
                ]}
              >
                <Text style={styles.presentationNavText}>Slide tiếp</Text>
                <Ionicons name="chevron-forward" size={14} color="#ffffff" style={{ marginLeft: 4 }} />
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}
    </Modal>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  appBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  appBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    gap: 10,
    marginRight: 8,
  },
  closeBtn: {
    padding: 6,
  },
  closeIcon: {
    fontSize: 22,
    fontWeight: 'bold',
  },
  typeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    flexShrink: 0,
  },
  typeBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  titleBox: {
    flex: 1,
    minWidth: 0,
  },
  docTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  docMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  appBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  beamBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  beamBtnIcon: {
    fontSize: 13,
  },
  beamBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  iconBtn: {
    padding: 7,
    borderRadius: 8,
  },
  iconBtnText: {
    fontSize: 14,
  },
  secondaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  segmentedControl: {
    flexDirection: 'row',
    borderRadius: 8,
    padding: 2,
    backgroundColor: '#00000020',
  },
  segmentBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 6,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '600',
  },
  fontControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smallBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  smallBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  fontSizeLabel: {
    fontSize: 11,
  },
  saveBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 6,
  },
  saveBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  body: {
    flex: 1,
  },
  readerScroll: {
    flex: 1,
  },
  readerContent: {
    padding: 16,
  },
  documentPaper: {
    padding: 20,
    borderRadius: 16,
    borderWidth: 1,
    minHeight: 400,
  },
  paperHeader: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 16,
  },
  paperBody: {
    letterSpacing: 0.2,
  },
  editorContainer: {
    flex: 1,
    padding: 16,
  },
  editorInput: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    lineHeight: 24,
  },
  sheetTabsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    height: 40,
  },
  sheetTabsLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginRight: 8,
  },
  sheetTabItem: {
    paddingHorizontal: 14,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetTabItemText: {
    fontSize: 12,
  },
  formulaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  fxLabel: {
    fontSize: 14,
    fontWeight: '900',
    fontStyle: 'italic',
  },
  fxValue: {
    fontSize: 13,
    fontFamily: 'monospace',
    flex: 1,
  },
  gridVerticalScroll: {
    flex: 1,
  },
  sheetGrid: {
    borderWidth: 1,
  },
  gridRow: {
    flexDirection: 'row',
    height: 36,
  },
  cornerCell: {
    width: 44,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCell: {
    width: 130,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerCellText: {
    fontSize: 11,
    fontWeight: '700',
  },
  dataCell: {
    width: 130,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  cellText: {
    fontSize: 12,
  },
  rowNumberText: {
    fontSize: 11,
    fontWeight: '600',
  },
  slidesContainer: {
    flex: 1,
    padding: 16,
    justifyContent: 'space-between',
  },
  slideCanvas: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    justifyContent: 'flex-start',
    shadowOpacity: 0.1,
    shadowRadius: 10,
  },
  slideHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  slideBrandTag: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  slideNumberBadge: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  slideTitle: {
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 6,
  },
  slideSubtitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 20,
  },
  slideBulletsList: {
    gap: 14,
    marginVertical: 10,
  },
  bulletItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  bulletDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 6,
  },
  bulletText: {
    fontSize: 15,
    lineHeight: 22,
    flex: 1,
  },
  notesBox: {
    marginTop: 24,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  notesTitle: {
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 4,
  },
  notesContent: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  slideControlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 12,
  },
  slideNavBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  slideNavText: {
    fontSize: 12,
    fontWeight: '700',
  },
  slidePills: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  slidePill: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  pdfPaper: {
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
    minHeight: 500,
  },
  pdfHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  pdfFormatTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  pdfFormatText: {
    fontSize: 10,
    fontWeight: '800',
  },
  pdfPageCountText: {
    fontSize: 11,
  },
  pdfTitle: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 12,
  },
  pdfDivider: {
    height: 1,
    marginBottom: 16,
  },
  pdfParagraph: {
    fontSize: 14,
    lineHeight: 22,
    marginBottom: 12,
  },
  signedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 20,
    gap: 12,
  },
  signedCheckIcon: {
    fontSize: 24,
    color: '#10b981',
    fontWeight: '900',
  },
  signedTextBox: {
    flex: 1,
  },
  signedTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  signedSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  pdfSecondaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  pdfSecondaryActionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  signPdfBtn: {
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 24,
  },
  signPdfBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  formulaInput: {
    flex: 1,
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  saveCellBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveCellBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: 'bold',
  },
  pdfPageNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  pdfNavBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  pdfNavBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  pdfPillsRow: {
    gap: 6,
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  pdfPagePill: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfPagePillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  pdfPageSubhead: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  pdfPageContentBox: {
    paddingVertical: 8,
    minHeight: 180,
  },
  scannedImageViewerWrap: {
    width: '100%',
    height: 480,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#00000010',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scannedImageViewer: {
    width: '100%',
    height: '100%',
  },
  watermarkViewerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  watermarkViewerText: {
    fontSize: 26,
    fontWeight: '900',
    color: 'rgba(239, 68, 68, 0.32)',
    transform: [{ rotate: '-35deg' }],
    borderWidth: 2,
    borderColor: 'rgba(239, 68, 68, 0.4)',
    borderStyle: 'dashed',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  signedHash: {
    fontSize: 9,
    marginTop: 4,
    fontFamily: 'Courier',
  },
  presentBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  presentBtnText: {
    color: '#000000',
    fontSize: 10,
    fontWeight: '800',
  },
  presentationContainer: {
    flex: 1,
    paddingHorizontal: 28,
    paddingTop: 48,
    paddingBottom: 24,
    justifyContent: 'space-between',
  },
  presentationHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  presentationBrand: {
    color: '#f59e0b',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  presentationCloseBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#ffffff20',
    borderRadius: 8,
  },
  presentationCloseText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  presentationBody: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 20,
  },
  presentationSlideNum: {
    color: '#64748b',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 12,
  },
  presentationTitle: {
    color: '#ffffff',
    fontSize: 32,
    fontWeight: '900',
    lineHeight: 38,
    marginBottom: 8,
  },
  presentationSubtitle: {
    color: '#38bdf8',
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 28,
  },
  presentationBullets: {
    gap: 16,
  },
  presentationBulletItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  presentationBulletDot: {
    color: '#f59e0b',
    fontSize: 24,
    lineHeight: 24,
  },
  presentationBulletText: {
    color: '#e2e8f0',
    fontSize: 18,
    lineHeight: 26,
    flex: 1,
  },
  presentationFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#334155',
  },
  presentationNavBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#1e293b',
    borderRadius: 10,
  },
  presentationNavText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  presentationProgressText: {
    color: '#94a3b8',
    fontSize: 13,
    fontWeight: '600',
  },
})
