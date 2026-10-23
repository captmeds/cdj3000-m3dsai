FROM --platform=linux/amd64 ubuntu:24.04@sha256:68ee22004a9109b44973313b02ff7b1de250f1de0f5ecb628d73f579aaff33ac
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends sudo git curl ca-certificates unzip xz-utils python3-venv python3-pip ffmpeg libicu74 && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /opt/node && curl -fsSL --retry 2 https://nodejs.org/dist/v24.22.1/SHASUMS256.txt -o /tmp/node-sha256.txt && node_archive=$(awk '$2 ~ /^node-v24\..*-linux-x64.tar.xz$/ {print $2}' /tmp/node-sha256.txt) && test -n "$node_archive" && curl -fLsS --retry 2 "https://nodejs.org/dist/v24.22.1/$node_archive" -o "/tmp/$node_archive" && (cd /tmp && grep " $node_archive\$" node-sha256.txt | sha256sum --check) && tar -xJf "/tmp/$node_archive" --strip-components=1 -C /opt/node && rm "/tmp/$node_archive"
ENV PATH=/opt/node/bin:/opt/pw158/bin:$PATH
RUN python3 -m venv /opt/pw158 && pip install playwright==1.58.0 && python -m playwright install-deps chromium webkit
RUN useradd -m -s /bin/bash runner && printf '%s\n' 'runner ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/runner && chmod 0440 /etc/sudoers.d/runner
USER runner
WORKDIR /home/runner
RUN python -m playwright install webkit
RUN mkdir -p browsers && curl -fLsS --retry 2 https://storage.googleapis.com/chrome-for-testing-public/155.0.8059.39/linux64/chrome-linux64.zip -o chrome.zip && unzip -q chrome.zip -d browsers && rm chrome.zip && browsers/chrome-linux64/chrome --version
RUN mkdir actions-runner && cd actions-runner && curl -fLsS --retry 2 https://github.com/actions/runner/releases/download/v2.338.1/actions-runner-linux-x64-2.338.1.tar.gz -o runner.tar.gz
RUN cd actions-runner && printf '%s\n' '08e9ccb3604d2462c24b5e33604dc30810296ca15cc65f23cffd4317eb144c37  runner.tar.gz' | sha256sum --check && tar xzf runner.tar.gz && rm runner.tar.gz && sudo ./bin/installdependencies.sh
ENV npm_config_prefer_offline=true
ENV WRANGLER_SEND_METRICS=false
RUN npx -y wrangler@4.86.0 --version && npx --offline -y wrangler@4.86.0 --version
WORKDIR /home/runner/actions-runner
RUN mkdir -p _work
CMD ["./run.sh"]
