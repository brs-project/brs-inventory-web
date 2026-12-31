import { Link } from 'react-router-dom'
import { PageNotice } from '@components/common/PageNotice'
import { button } from '@components/ui/styles'

export function NotFound() {
  return (
    <PageNotice fullScreen code="404" title="Page not found" actions={
      <>
        <Link to="/dashboard" className={button('main')}>Go to dashboard</Link>
        <button type="button" onClick={() => window.history.back()} className={button()}>Go back</button>
      </>
    }>
      This page does not exist, or the link is old.
    </PageNotice>
  )
}
