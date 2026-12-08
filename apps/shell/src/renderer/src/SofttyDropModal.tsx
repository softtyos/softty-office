import React, { useState, useEffect, useRef, useMemo } from 'react'
import { generateQrDataUrl } from './qrcodegen'

const MOBILE_APP_URL = 'https://office.softty.net'

export interface SofttyDropModalProps {
  isOpen: boolean
  onClose: () => void
  port?: number
  inline?: boolean
}

interface DropSession {
  version: number
  sessionId: string
  pin: string
  deviceName: string
  deviceType: string
  ips: string[]
  port: number
  expiresAt: number
}

interface PeerInfo {
  pin: string
  deviceName: string
  deviceType: string
  ip: string
}

export function SofttyDropModal({
  isOpen,
  onClose,
  port = 54321,
  inline = false,
}: SofttyDropModalProps): React.ReactElement | null {
  const [tab, setTab] = useState<'receive' | 'send'>('send')
  const [session, setSession] = useState<DropSession | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string>('')

  // Discovered Peers
  const [peers, setPeers] = useState<PeerInfo[]>([])
  const [selectedPeerPin, setSelectedPeerPin] = useState<string>('')
  const [showManualPin, setShowManualPin] = useState(false)

  // Send state
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [manualPin, setManualPin] = useState<string>('')
  const [sending, setSending] = useState(false)
  const [progress, setProgress] = useState(0)
  const [sendSuccess, setSendSuccess] = useState<string | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const appDownloadQrUrl = useMemo(() => generateQrDataUrl(MOBILE_APP_URL), [])

  // Fetch session & active peers
  const fetchSession = async () => {
    try {
      setLoading(true)
      setStatusMessage('')
      const res = await fetch(`http://127.0.0.1:${port}/api/softty-drop/session`)
      if (res.ok) {
        const data = await res.json()
        if (data.session) {
          setSession(data.session)
          const qrPayload = JSON.stringify({
            type: 'softty-drop',
            v: 2,
            pin: data.session.pin,
            name: data.session.deviceName,
            ips: data.session.ips,
            port: data.session.port,
            sid: data.session.sessionId,
          })
          setQrDataUrl(generateQrDataUrl(qrPayload))
        }
      }
    } catch {
      setStatusMessage('Không thể kết nối với dịch vụ Softty Drop nội bộ.')
    } finally {
      setLoading(false)
    }
  }

  const fetchPeers = async () => {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/softty-drop/peers`)
      if (res.ok) {
        const data = await res.json()
        const peerList: PeerInfo[] = data.peers || []
        setPeers(peerList)
        if (peerList.length > 0 && !selectedPeerPin) {
          setSelectedPeerPin(peerList[0].pin)
        }
      }
    } catch {
      // ignore
    }
  }

  const handleRefreshPin = async () => {
    try {
      setLoading(true)
      setStatusMessage('')
      const res = await fetch(`http://127.0.0.1:${port}/api/softty-drop/session/refresh`, {
        method: 'POST',
      })
      if (res.ok) {
        const data = await res.json()
        if (data.session) {
          setSession(data.session)
          const qrPayload = JSON.stringify({
            type: 'softty-drop',
            v: 2,
            pin: data.session.pin,
            name: data.session.deviceName,
            ips: data.session.ips,
            port: data.session.port,
            sid: data.session.sessionId,
          })
          setQrDataUrl(generateQrDataUrl(qrPayload))
        }
      }
    } catch {
      setStatusMessage('Không thể làm mới phiên nhận. Vui lòng thử lại.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (isOpen) {
      void fetchSession()
      void fetchPeers()
      const interval = setInterval(fetchPeers, 3000)
      return () => clearInterval(interval)
    }
  }, [isOpen])

  // Handle Send File to Peer (1-Touch or Manual)
  const handleSend = async () => {
    if (!selectedFile) {
      setSendError('Vui lòng chọn một tệp để gửi.')
      return
    }

    const cleanPin = (selectedPeerPin || manualPin).replace(/\s+/g, '').trim()
    if (!cleanPin) {
      setSendError('Chưa chọn thiết bị nhận. Hãy mở app trên điện thoại hoặc nhập mã kết nối.')
      return
    }

    try {
      setSending(true)
      setProgress(0.2)
      setSendError(null)
      setSendSuccess(null)

      const targetUrl = `http://127.0.0.1:${port}/api/softty-drop/relay/push`
      const headers: Record<string, string> = {
        'Content-Type': selectedFile.type || 'application/octet-stream',
        'X-Filename': encodeURIComponent(selectedFile.name),
        'X-Target-Pin': cleanPin,
      }

      setProgress(0.5)

      const buffer = await selectedFile.arrayBuffer()
      const sendRes = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: buffer,
      })

      setProgress(1.0)

      if (sendRes.ok) {
        const selectedPeer = peers.find((p) => p.pin === cleanPin)
        const peerName = selectedPeer ? selectedPeer.deviceName : `Thiết bị #${cleanPin}`
        setSendSuccess(`Đã gửi thành công tệp "${selectedFile.name}" sang ${peerName}!`)
        setSelectedFile(null)
      } else {
        const errJson = await sendRes.json().catch(() => ({}))
        setSendError(errJson.error || 'Gửi tệp không thành công. Hãy đảm bảo điện thoại đang mở app.')
      }
    } catch (err: any) {
      setSendError(err.message || 'Lỗi mạng khi truyền tệp.')
    } finally {
      setSending(false)
      setTimeout(() => setProgress(0), 1800)
    }
  }

  const openExternal = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  if (!isOpen) return null

  const content = (
    <div className={inline ? 'drop-page-inner' : 'softty-drop-modal'} onClick={(e) => e.stopPropagation()}>
      {/* Header */}
      <div className="drop-header">
        <div className="drop-header-title">
          <div className="drop-header-badge">📡</div>
          <div>
            <h2>Softty Drop</h2>
            <p>Chuyển tệp tức thì giữa Máy tính & Điện thoại qua cùng mạng Wi-Fi</p>
          </div>
        </div>
        {!inline && (
          <button className="drop-close-btn" onClick={onClose} aria-label="Đóng">
            ✕
          </button>
        )}
      </div>

      {/* Main 2-column grid */}
      <div className="drop-grid">
        {/* Left: Send / Receive workspace */}
        <section className="drop-panel">
          <div className="drop-tabs">
            <button
              type="button"
              className={`drop-tab ${tab === 'send' ? 'active' : ''}`}
              onClick={() => setTab('send')}
            >
              Gửi tệp sang Điện thoại
            </button>
            <button
              type="button"
              className={`drop-tab ${tab === 'receive' ? 'active' : ''}`}
              onClick={() => setTab('receive')}
            >
              Nhận tệp trên Máy tính
            </button>
          </div>

          {tab === 'send' && (
            <div className="drop-body">
              <div className="drop-section">
                <div className="drop-section-label">Thiết bị nhận (tự động phát hiện)</div>
                <div className="drop-peer-list">
                  {peers.length > 0 ? (
                    peers.map((p) => {
                      const isSelected = selectedPeerPin === p.pin
                      return (
                        <button
                          type="button"
                          key={p.pin}
                          className={`drop-peer-card ${isSelected ? 'selected' : ''}`}
                          onClick={() => {
                            setSelectedPeerPin(p.pin)
                            setShowManualPin(false)
                          }}
                        >
                          <div className="drop-peer-avatar">📱</div>
                          <div className="drop-peer-info">
                            <span className="drop-peer-name">{p.deviceName}</span>
                            <span className="drop-peer-status">Đang online • Sẵn sàng 1-chạm</span>
                          </div>
                          {isSelected && <span className="drop-peer-check">✓ Đã chọn</span>}
                        </button>
                      )
                    })
                  ) : (
                    <div className="drop-peer-empty">
                      <span className="drop-pulse-dot" />
                      <span>Đang quét thiết bị cùng mạng Wi-Fi… Mở app Softty Office trên điện thoại.</span>
                    </div>
                  )}
                </div>

                <div className="drop-manual-toggle">
                  <button
                    type="button"
                    className="drop-link-btn"
                    onClick={() => setShowManualPin(!showManualPin)}
                  >
                    {showManualPin
                      ? 'Ẩn nhập mã PIN thủ công'
                      : 'Hoặc nhập mã PIN 6 số thủ công (nếu không cùng Wi-Fi)'}
                  </button>
                </div>

                {showManualPin && (
                  <div className="drop-pin-input-row">
                    <input
                      type="text"
                      maxLength={6}
                      value={manualPin}
                      onChange={(e) => {
                        setManualPin(e.target.value.replace(/\D/g, ''))
                        setSelectedPeerPin('')
                      }}
                      placeholder="Nhập 6 số PIN (VD: 360507)"
                      className="drop-pin-input"
                    />
                  </div>
                )}
              </div>

              <div
                className={`drop-file-dropzone ${selectedFile ? 'has-file' : ''} ${isDragging ? 'dragging' : ''}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault()
                  setIsDragging(true)
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setIsDragging(false)
                  if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    setSelectedFile(e.dataTransfer.files[0])
                    setSendError(null)
                  }
                }}
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      setSelectedFile(e.target.files[0])
                      setSendError(null)
                    }
                  }}
                />
                <span className="drop-dropzone-icon">{selectedFile ? '📄' : '📁'}</span>
                {selectedFile ? (
                  <div className="drop-file-info">
                    <span className="drop-file-name">{selectedFile.name}</span>
                    <span className="drop-file-size">
                      {(selectedFile.size / 1024).toFixed(1)} KB • Bấm để chọn tệp khác
                    </span>
                  </div>
                ) : (
                  <div className="drop-file-placeholder">
                    <span className="drop-file-cta">Kéo thả tệp vào đây hoặc bấm để chọn</span>
                    <span className="drop-file-types">PDF, Word, Excel, PowerPoint, Ảnh, Text…</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="drop-send-submit-btn"
                onClick={handleSend}
                disabled={sending || !selectedFile || (!selectedPeerPin && manualPin.length !== 6)}
              >
                {sending ? 'Đang gửi tệp…' : 'Gửi tệp sang Điện thoại ngay'}
              </button>

              {progress > 0 && (
                <div className="drop-progress-container">
                  <div className="drop-progress-bar" style={{ width: `${progress * 100}%` }} />
                </div>
              )}

              {sendSuccess && <div className="drop-alert-success">{sendSuccess}</div>}
              {sendError && <div className="drop-alert-error">{sendError}</div>}
            </div>
          )}

          {tab === 'receive' && (
            <div className="drop-body">
              <div className="drop-receive-card">
                <div className="drop-receive-qr-col">
                  {loading ? (
                    <div className="drop-loading-box">
                      <div className="drop-spinner" />
                      <span>Đang khởi tạo mã kết nối…</span>
                    </div>
                  ) : qrDataUrl ? (
                    <div className="drop-qr-box">
                      <img src={qrDataUrl} alt="Mã QR kết nối Softty Drop" className="drop-qr-img" />
                    </div>
                  ) : (
                    <div className="drop-error-box">
                      {statusMessage || 'Không thể tạo mã QR.'}
                    </div>
                  )}
                </div>

                <div className="drop-receive-info-col">
                  <span className="drop-section-label">Trạng thái máy tính</span>
                  <div className="drop-status-pill">
                    <span className="drop-online-dot" />
                    <span>Sẵn sàng nhận tệp trực tiếp</span>
                  </div>

                  {session?.pin && (
                    <div className="drop-pin-display">
                      <span className="drop-pin-caption">Mã PIN kết nối:</span>
                      <span className="drop-pin-code">{session.pin}</span>
                    </div>
                  )}

                  <p className="drop-receive-hint">
                    Quét mã QR bằng app <strong>Softty Office</strong> trên điện thoại hoặc chọn máy tính này trong mục <strong>Drop</strong> để gửi tệp sang ngay.
                  </p>

                  <button
                    type="button"
                    className="drop-refresh-btn"
                    onClick={handleRefreshPin}
                    disabled={loading}
                  >
                    ↻ Làm mới phiên nhận
                  </button>
                </div>
              </div>

              <div className="drop-tips-box">
                <div className="drop-tip-item">
                  <span className="tip-badge">1</span>
                  <span>Mở ứng dụng <strong>Softty Office</strong> trên điện thoại</span>
                </div>
                <div className="drop-tip-item">
                  <span className="tip-badge">2</span>
                  <span>Vào tab <strong>Drop</strong> → Chọn tệp và bấm gửi sang Máy tính</span>
                </div>
                <div className="drop-tip-item">
                  <span className="tip-badge">3</span>
                  <span>Tệp tự động lưu vào <strong>Downloads/Softty Office</strong> và mở ngay</span>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Right: Mobile App Download Card */}
        <aside className="drop-download-card">
          <div className="drop-download-header">
            <span className="drop-download-badge">MOBILE APP</span>
            <h3>Tải Softty Office trên Điện thoại</h3>
            <p>Cần cài đặt ứng dụng Softty Office trên iOS hoặc Android để gửi & nhận tệp nhanh qua Softty Drop.</p>
          </div>

          <div className="drop-download-qr-wrap">
            <div className="drop-qr-box">
              <img src={appDownloadQrUrl} alt="Quét mã QR tải Softty Office Mobile" className="drop-download-qr" />
            </div>
            <span className="drop-download-qr-caption">Quét mã QR bằng camera điện thoại để tải app</span>
          </div>

          <div className="drop-download-actions">
            <button
              type="button"
              className="drop-store-btn"
              onClick={() => openExternal(MOBILE_APP_URL)}
            >
              <span> Tải cho iOS (App Store)</span>
              <span className="drop-store-arrow">↗</span>
            </button>
            <button
              type="button"
              className="drop-store-btn"
              onClick={() => openExternal(MOBILE_APP_URL)}
            >
              <span>▶ Tải cho Android (Google Play)</span>
              <span className="drop-store-arrow">↗</span>
            </button>
          </div>

          <div className="drop-download-link-row">
            <span>Hoặc truy cập trực tiếp:</span>
            <button
              type="button"
              className="drop-link-btn"
              onClick={() => openExternal(MOBILE_APP_URL)}
            >
              office.softty.net
            </button>
          </div>
        </aside>
      </div>
    </div>
  )

  return (
    <>
      {inline ? (
        <main className="main drop-page">{content}</main>
      ) : (
        <div className="softty-drop-modal-backdrop" onClick={onClose}>
          {content}
        </div>
      )}

      <style>{`
        .drop-page {
          flex: 1;
          min-width: 0;
          overflow-y: auto;
          padding: 28px 36px 40px;
          background: var(--chrome-bg, transparent);
          color: inherit;
        }
        .drop-page-inner {
          max-width: 1040px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 24px;
        }
        .softty-drop-modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.65);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 99999;
          padding: 24px;
        }
        .softty-drop-modal {
          background: var(--surface, #1e1e1e);
          color: inherit;
          width: 960px;
          max-width: 96vw;
          max-height: 90vh;
          overflow-y: auto;
          border-radius: 16px;
          border: 1px solid var(--border, rgba(128, 128, 128, 0.25));
          padding: 24px;
          display: flex;
          flex-direction: column;
          gap: 20px;
        }
        .drop-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
        }
        .drop-header-title {
          display: flex;
          align-items: center;
          gap: 14px;
        }
        .drop-header-badge {
          width: 44px;
          height: 44px;
          border-radius: 12px;
          background: var(--accent-soft, rgba(15, 127, 255, 0.14));
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 20px;
          flex-shrink: 0;
        }
        .drop-header h2 {
          margin: 0;
          font-size: 20px;
          font-weight: 600;
          line-height: 1.3;
        }
        .drop-header p {
          margin: 3px 0 0;
          font-size: 13px;
          opacity: 0.72;
        }
        .drop-close-btn {
          background: transparent;
          border: 1px solid var(--border, rgba(128, 128, 128, 0.25));
          color: inherit;
          width: 32px;
          height: 32px;
          border-radius: 8px;
          cursor: pointer;
          font-size: 14px;
        }
        .drop-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.55fr) minmax(280px, 340px);
          gap: 20px;
          align-items: start;
        }
        @media (max-width: 860px) {
          .drop-grid {
            grid-template-columns: 1fr;
          }
        }
        .drop-panel,
        .drop-download-card {
          background: var(--surface, rgba(255, 255, 255, 0.04));
          border: 1px solid var(--border, rgba(128, 128, 128, 0.2));
          border-radius: 14px;
          overflow: hidden;
        }
        .drop-tabs {
          display: flex;
          border-bottom: 1px solid var(--border, rgba(128, 128, 128, 0.2));
          padding: 6px;
          gap: 6px;
          background: var(--surface-subtle, rgba(128, 128, 128, 0.06));
        }
        .drop-tab {
          flex: 1;
          padding: 10px 14px;
          border: none;
          border-radius: 9px;
          background: transparent;
          color: inherit;
          opacity: 0.72;
          font-size: 13.5px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .drop-tab:hover {
          opacity: 1;
        }
        .drop-tab.active {
          background: var(--accent, #0f7fff);
          color: #ffffff;
          opacity: 1;
          font-weight: 600;
        }
        .drop-body {
          padding: 20px;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .drop-section {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .drop-section-label {
          font-size: 11.5px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          opacity: 0.65;
        }
        .drop-peer-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .drop-peer-card {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 12px 14px;
          border-radius: 10px;
          border: 1px solid var(--border, rgba(128, 128, 128, 0.25));
          background: var(--surface-subtle, rgba(128, 128, 128, 0.06));
          color: inherit;
          cursor: pointer;
          text-align: left;
          transition: border-color 0.15s, background 0.15s;
        }
        .drop-peer-card.selected {
          border-color: var(--accent, #0f7fff);
          background: var(--accent-soft, rgba(15, 127, 255, 0.12));
        }
        .drop-peer-avatar {
          font-size: 20px;
        }
        .drop-peer-info {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .drop-peer-name {
          font-size: 14px;
          font-weight: 600;
        }
        .drop-peer-status {
          font-size: 12px;
          color: #10b981;
        }
        .drop-peer-check {
          font-size: 12px;
          font-weight: 600;
          color: var(--accent, #0f7fff);
        }
        .drop-peer-empty {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 12px 14px;
          border-radius: 10px;
          background: var(--surface-subtle, rgba(128, 128, 128, 0.08));
          border: 1px dashed var(--border-strong, rgba(128, 128, 128, 0.3));
          font-size: 13px;
          opacity: 0.85;
        }
        .drop-pulse-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: var(--accent, #0f7fff);
          flex-shrink: 0;
          animation: dropPulse 1.5s infinite;
        }
        @keyframes dropPulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.35; transform: scale(0.85); }
        }
        .drop-manual-toggle {
          display: flex;
        }
        .drop-link-btn {
          background: none;
          border: none;
          padding: 0;
          color: var(--accent, #3f99ff);
          font-size: 12.5px;
          cursor: pointer;
          text-decoration: underline;
        }
        .drop-pin-input-row {
          display: flex;
        }
        .drop-pin-input {
          width: 100%;
          padding: 10px 14px;
          border-radius: 9px;
          border: 1px solid var(--border-strong, rgba(128, 128, 128, 0.3));
          background: var(--surface-subtle, rgba(128, 128, 128, 0.08));
          color: inherit;
          font-size: 14px;
          letter-spacing: 0.12em;
        }
        .drop-file-dropzone {
          border: 1.5px dashed var(--border-strong, rgba(128, 128, 128, 0.35));
          border-radius: 12px;
          padding: 32px 20px;
          text-align: center;
          cursor: pointer;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
          background: var(--surface-subtle, rgba(128, 128, 128, 0.05));
          transition: border-color 0.15s, background 0.15s;
        }
        .drop-file-dropzone:hover,
        .drop-file-dropzone.dragging,
        .drop-file-dropzone.has-file {
          border-color: var(--accent, #0f7fff);
          background: var(--accent-soft, rgba(15, 127, 255, 0.08));
        }
        .drop-dropzone-icon {
          font-size: 32px;
        }
        .drop-file-placeholder,
        .drop-file-info {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .drop-file-cta,
        .drop-file-name {
          font-size: 14px;
          font-weight: 600;
        }
        .drop-file-types,
        .drop-file-size {
          font-size: 12px;
          opacity: 0.65;
        }
        .drop-send-submit-btn {
          width: 100%;
          padding: 12px 18px;
          border-radius: 10px;
          border: none;
          background: var(--accent, #0f7fff);
          color: #ffffff;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          transition: opacity 0.15s, background 0.15s;
        }
        .drop-send-submit-btn:hover:not(:disabled) {
          background: var(--accent-hover, #0e72e5);
        }
        .drop-send-submit-btn:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
        .drop-progress-container {
          height: 6px;
          border-radius: 999px;
          background: var(--surface-subtle, rgba(128, 128, 128, 0.2));
          overflow: hidden;
        }
        .drop-progress-bar {
          height: 100%;
          background: var(--accent, #0f7fff);
          transition: width 0.2s ease;
        }
        .drop-alert-success {
          padding: 10px 14px;
          border-radius: 9px;
          background: rgba(16, 185, 129, 0.14);
          border: 1px solid rgba(16, 185, 129, 0.35);
          color: #10b981;
          font-size: 13px;
        }
        .drop-alert-error {
          padding: 10px 14px;
          border-radius: 9px;
          background: rgba(239, 68, 68, 0.14);
          border: 1px solid rgba(239, 68, 68, 0.35);
          color: #ef4444;
          font-size: 13px;
        }
        .drop-receive-card {
          display: flex;
          gap: 20px;
          align-items: center;
          padding: 18px;
          border-radius: 12px;
          background: var(--surface-subtle, rgba(128, 128, 128, 0.06));
          border: 1px solid var(--border, rgba(128, 128, 128, 0.2));
        }
        @media (max-width: 640px) {
          .drop-receive-card {
            flex-direction: column;
            align-items: stretch;
          }
        }
        .drop-receive-qr-col {
          flex-shrink: 0;
          display: flex;
          justify-content: center;
        }
        .drop-qr-box {
          background: #ffffff;
          padding: 10px;
          border-radius: 12px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
        }
        .drop-qr-img {
          width: 152px;
          height: 152px;
          display: block;
        }
        .drop-loading-box,
        .drop-error-box {
          width: 172px;
          min-height: 152px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          gap: 8px;
          font-size: 12.5px;
          opacity: 0.8;
          padding: 12px;
          border-radius: 10px;
          border: 1px dashed var(--border-strong, rgba(128, 128, 128, 0.3));
        }
        .drop-spinner {
          width: 24px;
          height: 24px;
          border: 2.5px solid var(--border, rgba(128, 128, 128, 0.3));
          border-top-color: var(--accent, #0f7fff);
          border-radius: 50%;
          animation: dropSpin 0.8s linear infinite;
        }
        @keyframes dropSpin {
          to { transform: rotate(360deg); }
        }
        .drop-receive-info-col {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .drop-status-pill {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
          font-weight: 600;
          color: #10b981;
        }
        .drop-online-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #10b981;
          flex-shrink: 0;
        }
        .drop-pin-display {
          display: flex;
          align-items: baseline;
          gap: 8px;
        }
        .drop-pin-caption {
          font-size: 12.5px;
          opacity: 0.7;
        }
        .drop-pin-code {
          font-size: 20px;
          font-weight: 700;
          letter-spacing: 0.16em;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }
        .drop-receive-hint {
          margin: 0;
          font-size: 12.5px;
          line-height: 1.5;
          opacity: 0.75;
        }
        .drop-refresh-btn {
          align-self: flex-start;
          padding: 8px 14px;
          border-radius: 8px;
          border: 1px solid var(--border-strong, rgba(128, 128, 128, 0.3));
          background: var(--surface, transparent);
          color: inherit;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
        }
        .drop-refresh-btn:hover:not(:disabled) {
          border-color: var(--accent, #0f7fff);
        }
        .drop-tips-box {
          display: flex;
          flex-direction: column;
          gap: 10px;
          padding: 14px 16px;
          border-radius: 10px;
          background: var(--surface-subtle, rgba(128, 128, 128, 0.06));
          border: 1px solid var(--border, rgba(128, 128, 128, 0.16));
        }
        .drop-tip-item {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 13px;
        }
        .tip-badge {
          width: 20px;
          height: 20px;
          border-radius: 50%;
          background: var(--accent, #0f7fff);
          color: #ffffff;
          font-size: 11px;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .drop-download-card {
          padding: 20px;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .drop-download-header {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .drop-download-badge {
          align-self: flex-start;
          font-size: 10.5px;
          font-weight: 700;
          letter-spacing: 0.06em;
          padding: 3px 8px;
          border-radius: 999px;
          background: var(--accent-soft, rgba(15, 127, 255, 0.14));
          color: var(--accent, #3f99ff);
        }
        .drop-download-header h3 {
          margin: 0;
          font-size: 15.5px;
          font-weight: 600;
        }
        .drop-download-header p {
          margin: 0;
          font-size: 12.5px;
          line-height: 1.5;
          opacity: 0.72;
        }
        .drop-download-qr-wrap {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
          padding: 14px;
          border-radius: 12px;
          background: var(--surface-subtle, rgba(128, 128, 128, 0.06));
        }
        .drop-download-qr {
          width: 144px;
          height: 144px;
          display: block;
        }
        .drop-download-qr-caption {
          font-size: 12px;
          opacity: 0.7;
          text-align: center;
        }
        .drop-download-actions {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .drop-store-btn {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 14px;
          border-radius: 9px;
          border: 1px solid var(--border-strong, rgba(128, 128, 128, 0.28));
          background: var(--surface-subtle, rgba(128, 128, 128, 0.06));
          color: inherit;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s;
        }
        .drop-store-btn:hover {
          border-color: var(--accent, #0f7fff);
          background: var(--accent-soft, rgba(15, 127, 255, 0.1));
        }
        .drop-store-arrow {
          opacity: 0.65;
        }
        .drop-download-link-row {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          font-size: 12px;
          opacity: 0.75;
        }
      `}</style>
    </>
  )
}
