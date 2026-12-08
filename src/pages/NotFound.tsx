import { Link } from 'react-router-dom'
import { PageNotice, primaryBtn, secondaryBtn } from '@components/common/PageNotice'

export function NotFound() {
  return (
    <PageNotice fullScreen code="404" title="Page not found" actions={
      <>
        <Link to="/dashboard" className={primaryBtn}>Go to dashboard</Link>
        <button type="button" onClick={() => window.history.back()} className={secondaryBtn}>Go back</button>
      </>
    }>
      This page does not exist, or the link is old.
    </PageNotice>
  )
}
