pipeline {
    agent any

    environment {
        LIGHTSAIL_IP = "13.201.135.30"
        SSH_CREDENTIALS_ID = "lightsail-ssh-key"
        REMOTE_BASE_DIR = "app"
    }

    stages {
        stage('Deploy Server') {
            steps {
                sshagent(credentials: [SSH_CREDENTIALS_ID]) {
                    sh """
                        ssh -o StrictHostKeyChecking=no ubuntu@${LIGHTSAIL_IP} '
                            # 1. Update Server Code
                            echo "⬇️ Pulling Server updates..."
                            cd ${REMOTE_BASE_DIR}/server
                            git pull origin main

                            # 2. Deploy ONLY Server
                            echo "🚀 Building Server..."
                            docker compose -f docker-compose.prod.yml up -d --build server
                            
                            # 3. Cleanup
                            docker image prune -f
                        '
                    """
                }
            }
        }
    }
}
