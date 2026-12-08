import { useEffect, useRef } from "react";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function SimulationInfo({ open, onClose }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose, open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="info-panel" role="dialog" aria-modal="true" aria-labelledby="simulation-info-title">
        <p className="eyebrow">ABOUT THIS SIMULATION</p>
        <h2 id="simulation-info-title">關於這個示意</h2>
        <p>這個版本還沒有接上真的語言模型。畫面上的切字、token 編號、星空座標、注意力比例和答案，目前都是預先寫好的示意資料，用來測試體驗流程。</p>
        <ul>
          <li>token 編號是示意數字；之後會換成真實 tokenizer 的 ID。</li>
          <li>站 2 星團座標是手動排的示意位置；之後會換成真實 embedding 降維到三維的結果。</li>
          <li>站 2 光束粗細是示意的注意力權重；「結構」「情緒」等法則名稱是詮釋性的示意，之後會換成開源模型實測挑選的注意力頭。</li>
          <li>滑鼠與鍵盤暫時代替實體裝置：點一下＝拍站 2 圓盤外圈發光的格子（數字鍵 1–8 拍指定的格、Space 拍最亮的格）、Enter 是站 2 的大按鈕、Space 是水泵。</li>
        </ul>
        <button ref={closeRef} type="button" className="primary-button" onClick={onClose}>回到體驗</button>
      </section>
    </div>
  );
}
