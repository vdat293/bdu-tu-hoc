import { useState } from 'react';
import { resolveBlockText } from './BlockNote.jsx';
import { getNetworkConfigKeys, resolveLessonNetwork } from './inf1003/network-cidr.js';
import { DEFAULT_REGION, GUIDE_REGIONS, regionShortName } from './inf1003/regions.js';

export default function GuideNetworkConfig({ networkConfig, values, onChange, onClear, vars: extraVars, region, onRegionChange }) {
  const [open, setOpen] = useState(false);
  const vpcs = Array.isArray(networkConfig?.vpcs) ? networkConfig.vpcs : [];
  if (vpcs.length === 0) return null;

  const { vars, autoSubnets, errors, hasCustom, hasError } = resolveLessonNetwork(networkConfig, values);
  const resolvedVars = { ...vars, ...(extraVars || {}) };
  const primaryVpc = vpcs[0];
  const allKeys = getNetworkConfigKeys(networkConfig);
  const hasRegionPicker = Boolean(region && onRegionChange);
  const hasCustomRegion = hasRegionPicker && region !== DEFAULT_REGION;
  const isCustomized = hasCustom || hasCustomRegion;
  const regionAreas = hasRegionPicker ? [...new Set(GUIDE_REGIONS.map((item) => item.area))] : [];

  const handleReset = (event) => {
    event.preventDefault();
    event.stopPropagation();
    onClear?.(allKeys);
  };

  const isOpen = open || hasError;

  return (
    <details
      className={`guide-network-config${isCustomized ? ' is-custom' : ''}${hasError ? ' is-error' : ''}`}
      open={isOpen}
    >
      <summary
        className="guide-network-config-summary"
        onClick={(event) => {
          event.preventDefault();
          setOpen((prev) => !prev);
        }}
      >
        <span className="guide-network-config-summary-main">
          <strong>Tùy chỉnh IP VPC &amp; Subnet</strong>
          <span className="guide-network-config-summary-preview">
            {hasRegionPicker && (
              <>
                Region: <code>{region}</code> ({regionShortName(region)})
                {' · '}
              </>
            )}
            {primaryVpc.name}: <code>{vars[primaryVpc.key]}</code>
            {vpcs.length > 1 && (
              <>
                {' · '}
                {vpcs.slice(1).map((v) => `${v.name}: ${vars[v.key]}`).join(' · ')}
              </>
            )}
          </span>
        </span>
        <span className="guide-network-config-summary-badges">
          {hasError && <span className="guide-network-badge is-error">Kiểm tra CIDR</span>}
          {!hasError && isCustomized && <span className="guide-network-badge is-custom">Đã tùy chỉnh</span>}
          {!hasError && !isCustomized && <span className="guide-network-badge">Mặc định</span>}
        </span>
      </summary>

      {(open || hasError) && (
        <div className="guide-network-config-body">
        {hasRegionPicker && (
          <div className="guide-network-group">
            <div className="guide-network-vpc-row">
              <div className="guide-quick-vars-field">
                <label className="guide-quick-vars-label" htmlFor="guide-net-region">
                  Vùng AWS (Region) cho toàn bài
                </label>
                <div className="guide-block-region-row">
                  <select
                    id="guide-net-region"
                    className="guide-block-region-select"
                    value={region}
                    onChange={(event) => onRegionChange(event.target.value)}
                  >
                    {regionAreas.map((area) => (
                      <optgroup key={area} label={area}>
                        {GUIDE_REGIONS.filter((item) => item.area === area).map((item) => (
                          <option key={item.code} value={item.code}>
                            {item.label} — {item.code}{item.code === DEFAULT_REGION ? ' (mặc định)' : ''}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  {hasCustomRegion && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onRegionChange(DEFAULT_REGION)}
                    >
                      Về mặc định ({DEFAULT_REGION})
                    </button>
                  )}
                </div>
                <p className="guide-quick-vars-field-hint">
                  Đổi vùng sẽ tự cập nhật AZ (<code>{region}a</code>, <code>{region}b</code>), sơ đồ kiến trúc, <code>AWS_REGION</code> / <code>S3_ENDPOINT_URL</code> trong <code>.env</code> và các bảng hướng dẫn xuyên suốt bài.
                </p>
              </div>
            </div>
          </div>
        )}
        <div className="guide-network-config-head">
          <p className="guide-network-config-hint">
            Tùy chọn: chỉ cần đổi CIDR của VPC là các subnet để trống sẽ tự chia lại theo dải mới, hoặc nhập riêng từng subnet nếu muốn. Mọi bảng, sơ đồ, lệnh và kiểm tra IP xuyên suốt bài sẽ tự cập nhật.
          </p>
          {hasCustom && onClear && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleReset}
            >
              Khôi phục IP mặc định
            </button>
          )}
        </div>

        <div className="guide-network-groups">
          {vpcs.map((vpc) => {
            const vpcInputId = `guide-net-${vpc.key}`;
            const vpcError = errors[vpc.key];
            const subnets = Array.isArray(vpc.subnets) ? vpc.subnets : [];
            return (
              <div key={vpc.key} className="guide-network-group">
                <div className="guide-network-vpc-row">
                  <div className="guide-quick-vars-field">
                    <label className="guide-quick-vars-label" htmlFor={vpcInputId}>
                      {vpc.label || `VPC ${vpc.name}`} (<code>{vpc.name}</code>)
                    </label>
                    <input
                      id={vpcInputId}
                      type="text"
                      className={`guide-quick-vars-input${vpcError ? ' is-invalid' : ''}`}
                      value={values?.[vpc.key] ?? ''}
                      placeholder={vpc.defaultCidr}
                      spellCheck={false}
                      autoComplete="off"
                      aria-invalid={vpcError ? 'true' : undefined}
                      onChange={(event) => onChange?.(vpc.key, event.target.value)}
                    />
                    {vpcError ? (
                      <p className="guide-network-field-error" role="alert">{vpcError}</p>
                    ) : (
                      <p className="guide-quick-vars-field-hint">
                        Đang dùng: <code>{vars[vpc.key]}</code> (mặc định {vpc.defaultCidr})
                      </p>
                    )}
                  </div>
                </div>

                {subnets.length > 0 && (
                  <div className="guide-network-subnet-grid">
                    {subnets.map((subnet) => {
                      const subInputId = `guide-net-${subnet.key}`;
                      const subError = errors[subnet.key];
                      const placeholder = autoSubnets[subnet.key] || subnet.defaultCidr;
                      return (
                        <div key={subnet.key} className="guide-quick-vars-field">
                          <label className="guide-quick-vars-label" htmlFor={subInputId}>
                            <code>{subnet.name}</code>
                            {subnet.az ? <span className="guide-network-az"> · {resolveBlockText(subnet.az, { vars: resolvedVars })}</span> : null}
                          </label>
                          <input
                            id={subInputId}
                            type="text"
                            className={`guide-quick-vars-input${subError ? ' is-invalid' : ''}`}
                            value={values?.[subnet.key] ?? ''}
                            placeholder={placeholder}
                            spellCheck={false}
                            autoComplete="off"
                            aria-invalid={subError ? 'true' : undefined}
                            onChange={(event) => onChange?.(subnet.key, event.target.value)}
                          />
                          {subError ? (
                            <p className="guide-network-field-error" role="alert">{subError}</p>
                          ) : (
                            <p className="guide-quick-vars-field-hint">
                              {subnet.role ? `${subnet.role} · ` : ''}Đang dùng: <code>{vars[subnet.key]}</code>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      )}
    </details>
  );
}
