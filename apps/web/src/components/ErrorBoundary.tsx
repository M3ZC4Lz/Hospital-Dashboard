import { Component } from 'react';
import type { ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="page-loading" role="alert">
          <strong>โหลดหน้านี้ไม่สำเร็จ</strong>
          <span>ลองรีเฟรชหน้า หากยังไม่ได้ ให้แจ้งผู้ดูแลระบบ</span>
          <button type="button" className="btn small" onClick={() => window.location.reload()}>
            รีเฟรชหน้า
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
