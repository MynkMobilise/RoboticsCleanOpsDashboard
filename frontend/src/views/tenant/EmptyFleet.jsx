// Shown on fleet screens while the tenant has no robots working at an active site.
// Explains what is missing and who can fix it: Mobilise gives robots, the tenant admin adds sites and maps robots.

import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useDash } from '../../state/DashboardContext.jsx';
import { Card, Icon } from '../../components/ui.jsx';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function EmptyFleet() {
  const { session } = useAuth();
  const { model } = useDash();
  const isAdmin = session.user.role === 'TENANT_ADMIN';
  const c = model.counts || { sites: 0, activeSites: 0, emptySites: 0, unmappedRobots: 0, robotsOnInactiveSites: 0, awaitingData: 0 };

  let title, text, step;
  if (c.awaitingData) {
    title = 'Waiting for the first data from your robots';
    text = `${plural(c.awaitingData, 'robot')} ${c.awaitingData === 1 ? 'is' : 'are'} mapped to a site but no status has come in yet. This usually takes a few seconds; refresh the page in a moment.`;
    step = null;
  } else if (!c.unmappedRobots && !c.robotsOnInactiveSites) {
    title = 'No robots yet';
    text = 'Mobilise has not given your organisation any robots yet. Once they do, map each robot to a site and it shows up here.';
    step = isAdmin && !c.sites ? 'Meanwhile you can add your sites.' : null;
  } else if (!c.activeSites) {
    title = c.sites ? 'All your sites are inactive' : 'Add your first site';
    text = `You have ${plural(c.unmappedRobots + c.robotsOnInactiveSites, 'robot')} but no active site for ${c.unmappedRobots + c.robotsOnInactiveSites === 1 ? 'it' : 'them'} to work at.`;
    step = isAdmin ? (c.sites ? 'Activate a site, then map robots to it.' : 'Add a site, then map your robots to it.') : 'Ask your tenant admin to add a site and map the robots to it.';
  } else {
    title = 'Map your robots to a site';
    text = `${plural(c.unmappedRobots, 'robot')} ${c.unmappedRobots === 1 ? 'is' : 'are'} not working at any site yet${c.robotsOnInactiveSites ? `, and ${plural(c.robotsOnInactiveSites, 'robot')} ${c.robotsOnInactiveSites === 1 ? 'is' : 'are'} at an inactive site` : ''}. The dashboard shows robots once they are mapped to an active site.`;
    step = isAdmin ? 'Choose a site for each robot.' : 'Ask your tenant admin to map them to a site.';
  }

  return (
    <Card title={title} sub="The dashboard fills in once robots are working at your sites">
      <div className="efleet">
        <span className="efleet-ic"><Icon n="robot" /></span>
        <div>
          <p>{text}</p>
          {step && <p className="amuted">{step}</p>}
          {isAdmin && <Link className="btn pri" to="/my-sites"><Icon n="pin" />Go to Sites &amp; robots</Link>}
        </div>
      </div>
    </Card>
  );
}
